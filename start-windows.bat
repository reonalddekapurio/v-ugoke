@echo off
rem Vうごけ をこのPCで起動します(ダブルクリック)
cd /d "%~dp0"
start "" http://localhost:8787/
python -m http.server 8787 --bind 127.0.0.1
