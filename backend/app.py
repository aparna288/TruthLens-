from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from truthlens import analyze_truthlens

BASE_DIR = Path(__file__).resolve().parent
FRONTEND_DIR = (BASE_DIR.parent / 'frontend').resolve()

app = FastAPI(
    title='TruthLens Backend',
    description='Python API for fake news verification and credibility analysis',
    version='1.0.0'
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=['*'],
    allow_methods=['*'],
    allow_headers=['*'],
)

class AnalyzeRequest(BaseModel):
    content: str
    source: str

class AnalyzeResponse(BaseModel):
    label: str
    credibility_score: int
    source_reliability: int
    reasoning: list[str]
    summary: str
    source_hint: str

app.mount('/', StaticFiles(directory=str(FRONTEND_DIR), html=True), name='frontend')

@app.post('/api/analyze', response_model=AnalyzeResponse)
def analyze(request: AnalyzeRequest):
    content = request.content.strip()
    source = request.source.strip()

    if not content or len(content) < 20:
        raise HTTPException(status_code=400, detail='Content must be at least 20 characters long.')
    if not source:
        raise HTTPException(status_code=400, detail='Source URL or domain is required.')

    result = analyze_truthlens(content, source)
    return result.__dict__

@app.get('/api/health')
def health():
    return {'status': 'ok', 'name': 'TruthLens API'}

if __name__ == '__main__':
    import uvicorn

    uvicorn.run('app:app', host='127.0.0.1', port=8000, reload=True)
