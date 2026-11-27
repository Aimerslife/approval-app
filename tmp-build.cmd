@echo off
cd /d d:\project\vuetify_approval\vite-project\approval-app
node node_modules\vite\bin\vite.js build > tmp-build.log 2>&1
echo EXIT=%ERRORLEVEL% >> tmp-build.log
