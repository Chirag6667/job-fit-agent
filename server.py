import json
import os
import queue
import threading

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from agent import run_agent

app = FastAPI(title="Job Fit Agent")

# Local dev origins, plus any deployed front-end address from ALLOWED_ORIGINS
# (comma-separated), for example: https://job-fit-agent-web.onrender.com
ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"]
ORIGINS += [
    o.strip().rstrip("/")
    for o in os.getenv("ALLOWED_ORIGINS", "").split(",")
    if o.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
)

ERROR_TEXT = "The AI service failed. Check your API key and try again."


class AnalyzeRequest(BaseModel):
    resume: str = Field(max_length=20000)
    job: str = Field(max_length=20000)
    api_key: str | None = None


def clean_key(req: AnalyzeRequest):
    """Use the visitor's key if given, else the server's own key, else refuse."""
    key = (req.api_key or "").strip() or None
    if not key and not os.getenv("GROQ_API_KEY"):
        raise HTTPException(status_code=400, detail="Please enter your Groq API key.")
    return key


@app.get("/health")
def health():
    """Lets the page wake a sleeping free server and check it is up."""
    return {"status": "ok"}


@app.post("/analyze")
def analyze(req: AnalyzeRequest):
    """Simple version: waits for the agent to finish, then returns everything."""
    key = clean_key(req)
    steps = []
    try:
        report = run_agent(req.resume, req.job, api_key=key, log=steps.append)
    except Exception:
        raise HTTPException(status_code=502, detail=ERROR_TEXT)
    return {"steps": steps, "report": report}


@app.post("/analyze/stream")
def analyze_stream(req: AnalyzeRequest):
    """Live version: sends each agent step to the browser as it happens."""
    key = clean_key(req)
    events = queue.Queue()

    def worker():
        try:
            report = run_agent(
                req.resume,
                req.job,
                api_key=key,
                log=lambda text: events.put({"type": "step", "text": text}),
            )
            events.put({"type": "report", "report": report})
        except Exception:
            events.put({"type": "error", "detail": ERROR_TEXT})
        finally:
            events.put(None)  # tells the stream to end

    threading.Thread(target=worker, daemon=True).start()

    def stream():
        while True:
            item = events.get()
            if item is None:
                break
            yield f"data: {json.dumps(item)}\n\n"

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )