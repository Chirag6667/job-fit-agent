import { useEffect, useState } from "react";

const API_URL = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

const SAMPLE_RESUME =
  "Sample candidate. Skills: Python, PyTorch, RAG, ChromaDB, FastAPI, Docker, SQL (basic).";
const SAMPLE_JOB =
  "Looking for an ML Engineer. Required: Python, SQL, Docker, RAG experience, Kubernetes.";

const STEP_LABELS = {
  get_job: "Reading the job description",
  get_resume: "Reading the resume",
  submit_report: "Writing the fit report",
};

const STATUS_LABELS = { match: "Match", partial: "Partial", missing: "Missing" };

function stepLabel(raw) {
  const name = raw.replace(/^Tool:\s*/, "");
  return STEP_LABELS[name] || name;
}

function useCountUp(target, duration = 900) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    let raf;
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min((now - start) / duration, 1);
      setValue(Math.round(target * (1 - Math.pow(1 - t, 3))));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return value;
}

function ScoreRing({ score }) {
  const shown = useCountUp(score);
  const radius = 54;
  const circ = 2 * Math.PI * radius;
  const [offset, setOffset] = useState(circ);

  useEffect(() => {
    const id = requestAnimationFrame(() => setOffset(circ * (1 - score / 10)));
    return () => cancelAnimationFrame(id);
  }, [score, circ]);

  const tone = score >= 8 ? "good" : score >= 5 ? "mid" : "low";
  return (
    <div className={`ring ${tone}`} role="img" aria-label={`Fit score ${score} out of 10`}>
      <svg viewBox="0 0 120 120">
        <circle className="ring-bg" cx="60" cy="60" r={radius} />
        <circle
          className="ring-fg"
          cx="60"
          cy="60"
          r={radius}
          strokeDasharray={circ}
          strokeDashoffset={offset}
        />
      </svg>
      <div className="ring-label">
        <span className="ring-num">{shown}</span>
        <span className="ring-max">/10</span>
      </div>
    </div>
  );
}

function Report({ report }) {
  const count = (s) => report.skills.filter((x) => x.status === s).length;
  return (
    <div className="report">
      <div className="report-top">
        <ScoreRing score={report.score} />
        <div>
          <p className="eyebrow">Fit summary</p>
          <p className="summary">{report.summary}</p>
          <p className="counts">
            <span className="c match">{count("match")} match</span>
            <span className="c partial">{count("partial")} partial</span>
            <span className="c missing">{count("missing")} missing</span>
          </p>
        </div>
      </div>

      <ul className="skills">
        {report.skills.map((s, i) => (
          <li
            key={`${s.name}-${i}`}
            className={`skill ${s.status}`}
            style={{ animationDelay: `${i * 90}ms` }}
          >
            <div className="skill-head">
              <span className="skill-name">{s.name}</span>
              <span className="pill">{STATUS_LABELS[s.status] || s.status}</span>
            </div>
            <p className="evidence">
              {s.evidence ? `\u201C${s.evidence}\u201D` : "No evidence found in the resume"}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function App() {
  const [resume, setResume] = useState("");
  const [job, setJob] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [status, setStatus] = useState("idle"); // idle | loading | done | error
  const [error, setError] = useState("");
  const [data, setData] = useState(null);
  const [shown, setShown] = useState(0);

  // Reveal the agent's steps one by one once the response arrives
  useEffect(() => {
    if (!data) return;
    setShown(0);
    const total = data.steps.length;
    const id = setInterval(() => {
      setShown((n) => {
        if (n >= total) {
          clearInterval(id);
          return n;
        }
        return n + 1;
      });
    }, 450);
    return () => clearInterval(id);
  }, [data]);

  async function analyze() {
    setStatus("loading");
    setError("");
    setData(null);
    setShown(0);
    try {
      const res = await fetch(`${API_URL}/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resume, job, api_key: apiKey.trim() || null }),
      });
      if (!res.ok) {
        let msg = "Something went wrong. Please try again.";
        try {
          const body = await res.json();
          if (typeof body.detail === "string") msg = body.detail;
          else if (res.status === 422)
            msg = "Please fill both boxes (up to 20,000 characters each).";
        } catch {
          /* keep the default message */
        }
        throw new Error(msg);
      }
      setData(await res.json());
      setStatus("done");
    } catch (e) {
      setError(
        e.message === "Failed to fetch"
          ? "Can't reach the server. Is it running?"
          : e.message
      );
      setStatus("error");
    }
  }

  function useSample() {
    setResume(SAMPLE_RESUME);
    setJob(SAMPLE_JOB);
  }

  const canRun = resume.trim() && job.trim() && status !== "loading";
  const stepsDone = data && shown >= data.steps.length;
  const report = data?.report;

  return (
    <div className="page">
      <div className="aurora" aria-hidden="true" />

      <header className="hero">
        <span className="badge">AI agent</span>
        <h1>
          Job Fit <span className="grad">Agent</span>
        </h1>
        <p className="tagline">
          Paste a resume and a job post. The agent reads both, compares the skills, and
          scores the match with evidence from your own words.
        </p>
      </header>

      <main className="grid">
        <section className="panel">
          <h2>Your input</h2>

          <label htmlFor="resume">Resume</label>
          <textarea
            id="resume"
            rows={7}
            maxLength={20000}
            placeholder="Paste your resume text…"
            value={resume}
            onChange={(e) => setResume(e.target.value)}
          />

          <label htmlFor="job">Job description</label>
          <textarea
            id="job"
            rows={7}
            maxLength={20000}
            placeholder="Paste the job description…"
            value={job}
            onChange={(e) => setJob(e.target.value)}
          />

          <label htmlFor="key">
            Groq API key <span className="hint">(free at console.groq.com)</span>
          </label>
          <input
            id="key"
            type="password"
            autoComplete="off"
            placeholder="gsk_…"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
          />

          <div className="actions">
            <button className="btn primary" onClick={analyze} disabled={!canRun}>
              {status === "loading" ? "Agent is working…" : "Analyze fit"}
            </button>
            <button className="btn ghost" onClick={useSample} disabled={status === "loading"}>
              Use sample
            </button>
          </div>
          <p className="fine">
            Not stored by this app. Your text is processed through Groq&rsquo;s API.
          </p>
        </section>

        <section className="panel" aria-live="polite">
          <h2>Agent activity</h2>

          {status === "idle" && (
            <div className="empty">
              <div className="orb" />
              <p>Run the agent to watch it read, compare and score.</p>
            </div>
          )}

          {status === "loading" && (
            <ul className="trace">
              <li className="step working">
                <span className="dot pulse" />
                Agent is working…
              </li>
              <li className="skeleton" />
              <li className="skeleton short" />
            </ul>
          )}

          {status === "error" && <div className="alert">{error}</div>}

          {data && (
            <ul className="trace">
              {data.steps.slice(0, shown).map((s, i) => (
                <li key={i} className="step done">
                  <span className="tick">&#10003;</span>
                  {stepLabel(s)}
                </li>
              ))}
              {!stepsDone && (
                <li className="step working">
                  <span className="dot pulse" />
                  Thinking…
                </li>
              )}
            </ul>
          )}

          {stepsDone && report && (report.error ? (
            <div className="alert">{report.error}</div>
          ) : (
            <Report report={report} />
          ))}
        </section>
      </main>

      <footer className="foot">Built with Python · Groq · FastAPI · React</footer>
    </div>
  );
}