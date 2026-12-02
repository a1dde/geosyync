# Локальный просмотр фронтенда

В PowerShell из корня проекта:

```powershell
cd web/frontend
npm ci
npm run dev -- --host 127.0.0.1
```

[http://127.0.0.1:5173](http://127.0.0.1:5173).

```Сборка APK:
npm --prefix web/frontend ci
.\web\frontend\android\build_apk.ps1
```
