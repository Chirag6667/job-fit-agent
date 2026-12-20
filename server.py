import json
import queue
import threading

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from agent import run_agent

app = FastAPI(title="Job Fit Agent")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

ERROR_TEXT = "The AI service failed. Check your API key and try again."


class AnalyzeRequest(BaseModel):
    resume: str = Field(max_length=20000)
    job: str = Field(max_length=20000)
    api_key: str | None = None


@app.post("/analyze")
def analyze(req: AnalyzeRequest):
    """Simple version: waits for the agent to finish, then returns everything."""
    steps = []
    try:
        report = run_agent(req.resume, req.job, api_key=req.api_key, log=steps.append)
    except Exception:
        raise HTTPException(status_code=502, detail=ERROR_TEXT)
    return {"steps": steps, "report": report}


@app.post("/analyze/stream")
def analyze_stream(req: AnalyzeRequest):
    """Live version: sends each agent step to the browser as it happens."""
    events = queue.Queue()

    def worker():
        try:
            report = run_agent(
                req.resume,
                req.job,
                api_key=req.api_key,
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