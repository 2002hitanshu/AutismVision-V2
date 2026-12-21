@echo off
start "" http://localhost:8080/
py "%~dp0tools\serve.py" 8080
pause
