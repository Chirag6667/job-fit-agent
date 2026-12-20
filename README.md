# Job Fit Agent
**Live demo:** https://job-fit-agent-1.onrender.com  
Notes:
- Free hosting: after a period of inactivity, the first load can take up to a minute.  
- You need a free Groq API key from console.groq.com. It is sent with your request and not stored by the app.  
- If the page says it can't reach the server, an ad blocker or privacy extension may be blocking the request. Pause it for this site and reload.

Paste a resume and a job description. An LLM agent reads both through tools, compares the skills, and returns a structured fit report with a score and evidence quoted from the resume.

## How it works

- **Agent loop** (Python): the model, `openai/gpt-oss-20b` on Groq, decides which tool to call. Python runs the tool and returns the result. This repeats until the model submits its report.
- **Tools:** `get_job`, `get_resume`, `submit_report`. The last one has a typed schema (skills with status and evidence, score, summary), so the output is clean JSON.
- **Guardrails:**
  - step limit
  - tool-name allowlist; the model cannot read arbitrary files
  - empty-input handling
  - input length caps
  - API errors never expose details
- **API:** FastAPI endpoint `POST /analyze`.
- **UI:** React + Vite.

## Run locally

Backend:

```bash
python -m venv .venv
.venv\Scripts\activate        # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
```

Create a `.env` file with a free key from console.groq.com:

```
GROQ_API_KEY=your_key_here
```

```bash
uvicorn server:app --reload
```

Frontend, in a second terminal:

```bash
cd web
npm install
npm run dev
```

Open http://localhost:5173. You can also run the agent from the terminal: copy `sample_resume.txt` to `resume.txt`, then run `python agent.py`.

## Limits

- LLM output varies between runs. Treat the score as a guide, not a verdict.
- Free-tier rate limits apply.
- Nothing is stored by this app. Text is processed through Groq's API.
