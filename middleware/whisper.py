"""
Transcription middleware for the Dataverse injector app.

Flow: React app -> POST /jobs (file id + options) -> middleware pulls the file from
Dataverse server-to-server with the user's own token -> sends it to the university
Whisper service -> stores the normalized transcript until the user saves it to DV.

Install:  pip install fastapi "uvicorn[standard]" httpx
Run:      DV_BASE_URL=https://demo.ssh.datastations.nl \
          WHISPER_URL=https://whisper.example.edu \
          ALLOWED_ORIGINS=https://demo.ssh.datastations.nl \
          uvicorn transcribe_middleware:app --port 8000
Use ONE uvicorn worker: running jobs live in-process as asyncio tasks.
"""
import asyncio
import json
import os
import sqlite3
import tempfile
import time
import uuid
from contextlib import asynccontextmanager, closing
from pathlib import Path
from urllib.parse import urljoin

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

# ----------------------------------------------------------------- config
DV_BASE = os.environ["DV_BASE_URL"].rstrip("/")  # fixed server-side: never accept from client (SSRF)
WHISPER_URL = os.environ["WHISPER_URL"].rstrip("/")
WHISPER_HEADERS = (
    {"Authorization": f"Bearer {os.environ['WHISPER_API_KEY']}"} if os.environ.get("WHISPER_API_KEY") else {}
)
DB_PATH = os.environ.get("DB_PATH", "jobs.db")
TMP_DIR = os.environ.get("TMP_DIR", tempfile.gettempdir())
RESULT_TTL_DAYS = int(os.environ.get("RESULT_TTL_DAYS", "7"))
MAX_CONCURRENT = int(os.environ.get("MAX_CONCURRENT", "2"))
MAX_BYTES = int(os.environ.get("MAX_FILE_BYTES", str(4 * 1024**3)))
JOB_TIMEOUT_S = int(os.environ.get("JOB_TIMEOUT_S", str(2 * 3600)))
ALLOWED_ORIGINS = [o for o in os.environ.get("ALLOWED_ORIGINS", "").split(",") if o]

sem = asyncio.Semaphore(MAX_CONCURRENT)
tasks: set[asyncio.Task] = set()  # keep references so tasks aren't garbage collected


# --------------------------------------------------------------------- db
SCHEMA = """
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,            -- Dataverse user identifier, e.g. @jdoe
  dataset_pid TEXT NOT NULL,
  file_id INTEGER NOT NULL,
  filename TEXT,
  language TEXT NOT NULL,
  diarize INTEGER NOT NULL,
  num_speakers INTEGER,
  status TEXT NOT NULL,           -- queued | downloading | transcribing | done | failed
  error TEXT,
  token TEXT,                     -- only kept until the download has finished
  external_id TEXT,               -- job id at the whisper service
  result TEXT,                    -- normalized transcript JSON
  created_at REAL NOT NULL,
  updated_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS jobs_owner_pid ON jobs(owner, dataset_pid);
"""


def q(sql: str, args: tuple = ()):
    with closing(sqlite3.connect(DB_PATH)) as c, c:  # `with c` commits
        c.row_factory = sqlite3.Row
        return c.execute(sql, args).fetchall()


def update(job_id: str, **fields):
    fields["updated_at"] = time.time()
    cols = ", ".join(f"{k}=?" for k in fields)
    q(f"UPDATE jobs SET {cols} WHERE id=?", (*fields.values(), job_id))


def public(row, include_result: bool = False) -> dict:
    keys = ("id", "dataset_pid", "file_id", "filename", "language", "num_speakers",
            "status", "error", "created_at", "updated_at")
    d = {k: row[k] for k in keys}
    d["diarize"] = bool(row["diarize"])
    if include_result and row["result"]:
        d["result"] = json.loads(row["result"])
    return d


# ------------------------------------------------------------------- auth
async def current_user(x_dataverse_key: str = Header(...)) -> tuple[str, str]:
    """Validate the user's DV API token; returns (token, user identifier)."""
    async with httpx.AsyncClient(timeout=15) as c:
        r = await c.get(f"{DV_BASE}/api/users/:me", headers={"X-Dataverse-key": x_dataverse_key})
    if r.status_code != 200:
        raise HTTPException(401, "Invalid Dataverse API token")
    return x_dataverse_key, r.json()["data"]["identifier"]


def owned_job(job_id: str, owner: str):
    rows = q("SELECT * FROM jobs WHERE id=? AND owner=?", (job_id, owner))
    if not rows:
        raise HTTPException(404, "Job not found")  # same answer for "not yours" and "doesn't exist"
    return rows[0]


# -------------------------------------------------------------- dataverse
async def file_meta(token: str, file_id: int) -> dict:
    """Pre-flight: can this user see the file at all? Parsing is tolerant, verify against your DV version."""
    async with httpx.AsyncClient(timeout=15) as c:
        r = await c.get(f"{DV_BASE}/api/files/{file_id}", headers={"X-Dataverse-key": token})
    if r.status_code in (401, 403):
        raise HTTPException(403, "You don't have access to this file")
    if r.status_code != 200:
        raise HTTPException(404, "File not found in Dataverse")
    data = r.json().get("data", {})
    df = data.get("dataFile", {})
    return {"filename": data.get("label") or df.get("filename"), "size": df.get("filesize")}


async def download_from_dv(job) -> Path:
    fd, name = tempfile.mkstemp(suffix=Path(job["filename"] or "").suffix, dir=TMP_DIR)
    os.close(fd)
    path = Path(name)
    url = f"{DV_BASE}/api/access/datafile/{job['file_id']}"
    async with httpx.AsyncClient(timeout=httpx.Timeout(30, read=300)) as c:
        r = await c.send(c.build_request("GET", url, headers={"X-Dataverse-key": job["token"]}), stream=True)
        # S3-backed installs answer with a redirect to a presigned URL: follow it
        # manually so the DV token is never sent to the storage host.
        if r.status_code in (301, 302, 303, 307, 308):
            loc = urljoin(url, r.headers["location"])
            await r.aclose()
            r = await c.send(c.build_request("GET", loc), stream=True)
        try:
            if r.status_code != 200:
                raise RuntimeError(f"Dataverse download failed (HTTP {r.status_code})")
            with open(path, "wb") as f:
                async for chunk in r.aiter_bytes(1 << 20):
                    f.write(chunk)
        finally:
            await r.aclose()
    return path


# ---------------------------------------------------------------- whisper
# PLACEHOLDER: adapt these three functions to the university service's real API.
# Everything whisper-specific is isolated here so the rest never changes.
async def whisper_submit(path: Path, job) -> str:
    data = {"language": job["language"], "diarize": str(bool(job["diarize"])).lower()}
    if job["diarize"] and job["num_speakers"]:
        data["num_speakers"] = str(job["num_speakers"])
    async with httpx.AsyncClient(timeout=httpx.Timeout(30, read=600, write=900)) as c:
        with open(path, "rb") as f:
            r = await c.post(f"{WHISPER_URL}/transcribe", headers=WHISPER_HEADERS, data=data,
                             files={"file": (job["filename"] or path.name, f)})
    r.raise_for_status()
    return str(r.json()["job_id"])


async def whisper_wait(external_id: str) -> dict:
    delay, started = 5.0, time.time()
    async with httpx.AsyncClient(timeout=30) as c:
        while time.time() - started < JOB_TIMEOUT_S:
            r = await c.get(f"{WHISPER_URL}/jobs/{external_id}", headers=WHISPER_HEADERS)
            r.raise_for_status()
            body = r.json()
            if body["status"] == "done":
                return body["result"]
            if body["status"] == "failed":
                raise RuntimeError(f"Whisper service failed: {body.get('error', 'unknown error')}")
            await asyncio.sleep(delay)
            delay = min(delay * 1.5, 30)
    raise RuntimeError("Timed out waiting for the Whisper service")


def normalize(raw: dict, job) -> dict:
    """Map the service's output to the stable shape the React editor consumes."""
    return {
        "language": raw.get("language") or job["language"],
        "diarized": bool(job["diarize"]),
        "segments": [
            {"start": s["start"], "end": s["end"], "speaker": s.get("speaker"), "text": s["text"].strip()}
            for s in raw.get("segments", [])
        ],
    }


# ----------------------------------------------------------------- worker
async def run_job(job_id: str):
    async with sem:
        path = None
        try:
            job = q("SELECT * FROM jobs WHERE id=?", (job_id,))[0]
            if not job["external_id"]:  # fresh job (a restarted job with an external id just resumes polling)
                update(job_id, status="downloading")
                path = await download_from_dv(job)
                update(job_id, token=None)  # token no longer needed once the file is local
                ext = await whisper_submit(path, job)
                update(job_id, external_id=ext, status="transcribing")
                job = q("SELECT * FROM jobs WHERE id=?", (job_id,))[0]
            raw = await whisper_wait(job["external_id"])
            update(job_id, status="done", result=json.dumps(normalize(raw, job)), error=None)
        except Exception as e:  # noqa: BLE001
            update(job_id, status="failed", error=str(e)[:500])
        finally:
            update(job_id, token=None)
            if path:
                path.unlink(missing_ok=True)


def spawn(job_id: str):
    t = asyncio.create_task(run_job(job_id))
    tasks.add(t)
    t.add_done_callback(tasks.discard)


async def purge_loop():
    while True:
        q("DELETE FROM jobs WHERE updated_at < ?", (time.time() - RESULT_TTL_DAYS * 86400,))
        await asyncio.sleep(3600)


@asynccontextmanager
async def lifespan(_: FastAPI):
    with closing(sqlite3.connect(DB_PATH)) as c, c:
        c.executescript(SCHEMA)
    # resume jobs that were running when the process stopped
    for row in q("SELECT * FROM jobs WHERE status IN ('queued','downloading','transcribing')"):
        if row["external_id"] or row["token"]:
            if row["status"] == "downloading":
                update(row["id"], status="queued")
            spawn(row["id"])
        else:
            update(row["id"], status="failed", error="Interrupted by a restart, please resubmit")
    purger = asyncio.create_task(purge_loop())
    yield
    purger.cancel()


# -------------------------------------------------------------------- api
app = FastAPI(title="DV transcription middleware", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["X-Dataverse-key", "Content-Type"],
)


class JobIn(BaseModel):
    dataset_pid: str                              # e.g. "doi:10.80727/SSS/EQQQXC"
    file_id: int                                  # DV datafile id
    language: str = Field(default="auto", max_length=12)  # "nl", "en", ... or "auto"
    diarize: bool = False
    num_speakers: int | None = Field(default=None, ge=1, le=20)  # only used if diarize


@app.post("/jobs", status_code=202)
async def create_job(body: JobIn, auth=Depends(current_user)):
    token, owner = auth
    meta = await file_meta(token, body.file_id)
    if meta["size"] and meta["size"] > MAX_BYTES:
        raise HTTPException(413, "File too large")
    job_id = uuid.uuid4().hex
    now = time.time()
    q(
        "INSERT INTO jobs (id, owner, dataset_pid, file_id, filename, language, diarize, num_speakers,"
        " status, token, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
        (job_id, owner, body.dataset_pid, body.file_id, meta["filename"], body.language,
         int(body.diarize), body.num_speakers if body.diarize else None, "queued", token, now, now),
    )
    spawn(job_id)
    return {"id": job_id, "status": "queued"}


@app.get("/jobs")
async def list_jobs(pid: str | None = None, auth=Depends(current_user)):
    _, owner = auth
    rows = q(
        "SELECT * FROM jobs WHERE owner=? AND (? IS NULL OR dataset_pid=?) ORDER BY created_at DESC",
        (owner, pid, pid),
    )
    return [public(r) for r in rows]


@app.get("/jobs/{job_id}")
async def get_job(job_id: str, auth=Depends(current_user)):
    return public(owned_job(job_id, auth[1]))


@app.get("/jobs/{job_id}/result")
async def get_result(job_id: str, auth=Depends(current_user)):
    job = owned_job(job_id, auth[1])
    if job["status"] != "done":
        raise HTTPException(409, f"Job is {job['status']}")
    return public(job, include_result=True)


@app.delete("/jobs/{job_id}", status_code=204)
async def delete_job(job_id: str, auth=Depends(current_user)):
    owned_job(job_id, auth[1])
    q("DELETE FROM jobs WHERE id=?", (job_id,))