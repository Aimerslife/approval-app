@echo off
cd /d d:\project\vuetify_approval\vite-project\approval-app
node node_modules\vite\bin\vite.js build > scripts\tmp-build-out2.txt 2>&1
if errorlevel 1 (echo BUILD-EXIT-FAIL >> scripts\tmp-build-out2.txt) else (echo BUILD-EXIT-OK >> scripts\tmp-build-out2.txt)
