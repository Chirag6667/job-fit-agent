from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from agent import run_agent

app = FastAPI(title="Job Fit Agent")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],   # the React dev server, added later
    allow_methods=["*"],
    allow_headers=["*"],
)


class AnalyzeRequest(BaseModel):
    resume: str = Field(max_length=20000)
    job: str = Field(max_length=20000)
    api_key: str | None = None


@app.post("/analyze")
def analyze(req: AnalyzeRequest):
    steps = []
    try:
        report = run_agent(req.resume, req.job, api_key=req.api_key, log=steps.append)
    except Exception:
        raise HTTPException(
            status_code=502,
            detail="The AI service failed. Check your API key and try again.",
        )
    return {"steps": steps, "report": report}