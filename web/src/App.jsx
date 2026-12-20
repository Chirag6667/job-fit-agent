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
  const [steps, setSteps] = useState([]);
  const [report, setReport] = useState(null);
  const [server, setServer] = useState("checking"); // checking | waking | ready | offline
  const [slow, setSlow] = useState(false);

  // Ping the server on load. On free hosting it may be asleep and need up to a minute.
  useEffect(() => {
    let stop = false;
    const slowTimer = setTimeout(() => setSlow(true), 2500);
    async function ping(attempt) {
      try {
        const r = await fetch(`${API_URL}/health`);
        if (r.ok) {
          if (!stop) setServer("ready");
          return;
        }
      } catch {
        /* not reachable yet */
      }
      if (stop) return;
      if (attempt >= 30) {
        setServer("offline");
        return;
      }
      setServer("waking");
      setTimeout(() => ping(attempt + 1), 3000);
    }
    ping(0);
    return () => {
      stop = true;
      clearTimeout(slowTimer);
    };
  }, []);

  async function analyze() {
    setStatus("loading");
    setError("");
    setSteps([]);
    setReport(null);
    try {
      const res = await fetch(`${API_URL}/analyze/stream`, {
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

      // Read the live event stream: each event arrives as "data: {...}\n\n"
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let gotReport = false;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n\n");
        buffer = parts.pop();
        for (const part of parts) {
          const line = part.trim();
          if (!line.startsWith("data:")) continue;
          const evt = JSON.parse(line.slice(5).trim());
          if (evt.type === "step") {
            setSteps((prev) => [...prev, evt.text]);
          } else if (evt.type === "report") {
            setReport(evt.report);
            gotReport = true;
          } else if (evt.type === "error") {
            throw new Error(evt.detail);
          }
        }
      }
      if (!gotReport) throw new Error("The connection closed before a report arrived.");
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

  const needsKey = import.meta.env.PROD; // deployed site: visitors bring their own key
  const canRun =
    resume.trim() && job.trim() && (!needsKey || apiKey.trim()) && status !== "loading";
  const showServer =
    server === "ready" || server === "offline" || (slow && server !== "ready");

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
        {showServer && (
          <span className={`status ${server === "checking" ? "waking" : server}`}>
            <span className="led" />
            {server === "ready" && "Server ready"}
            {server === "offline" && "Server unreachable"}
            {(server === "waking" || server === "checking") &&
              "Waking the server\u2026 free hosting can take up to a minute"}
          </span>
        )}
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
            Groq API key{" "}
            <span className="hint">
              ({needsKey ? "required" : "optional locally"} &middot; free at console.groq.com)
            </span>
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

          {(status === "loading" || steps.length > 0) && (
            <ul className="trace">
              {steps.map((s, i) => (
                <li key={i} className="step done">
                  <span className="tick">&#10003;</span>
                  {stepLabel(s)}
                </li>
              ))}
              {status === "loading" && (
                <li className="step working">
                  <span className="dot pulse" />
                  {steps.length === 0 ? "Agent is starting\u2026" : "Thinking\u2026"}
                </li>
              )}
            </ul>
          )}

          {status === "error" && <div className="alert">{error}</div>}

          {report &&
            (report.error ? (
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