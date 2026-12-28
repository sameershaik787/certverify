@echo off
title CertiVerify Server
echo Starting CertiVerify (FastAPI + React UI on http://localhost:8000)...
cd /d "%~dp0backend"
start "" http://localhost:8000
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
