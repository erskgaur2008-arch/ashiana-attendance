# QR se Print agent

Runs on the school computer that is connected to the printer. It prints new QR se Print requests
silently on the printer chosen on this PC (installer asks; change later from Start menu → "QR se Print - change printer"),
and reports Printed / Failed back so the admin Report and Log stay accurate.

## One-time setup (Windows)
1. Install **Node.js 18 or newer** (https://nodejs.org) and **SumatraPDF** (https://www.sumatrapdfreader.org). PDF and photos print through SumatraPDF. Word/PowerPoint files need Microsoft Office on this computer.
2. Copy this `print-agent` folder to the computer.
3. Copy `config.example.json` to `config.json`.
4. In the admin page open **QR se Print → Counters → (your counter) → Create agent key**, copy the key (shown once) and paste it into `config.json` as `agentKey`.
5. Double-click `start-agent.bat`. Leave the window open (or add it to Windows Startup).
6. In the admin page the agent shows **Online**; tick **Auto-print** and press **Save**. The printer is shown there (it is chosen on the PC; add `"printerName": "<exact printer name>"` to `config.json` if you install manually).

## Start automatically with Windows (recommended)
Double-click `install-autostart.bat`. It adds the agent to Windows Startup (hidden, no window; messages go to `agent.log`) and starts it right away. To undo, double-click `uninstall-autostart.bat`. If you move this folder, run the installer again from the new location.

## Notes
- With Auto-print off, new requests wait in the queue until you press **Print now**.
- Failed jobs show the reason; press **Reprint** to retry.
- A new agent key stops the old one. `config.json` holds a secret, so do not share or commit it (it is git-ignored).
- Test without a printer: set `"dryRun": true` in `config.json`; the agent only logs what it would print.

## Desktop app
The installer (`QR-se-Print-Setup.exe`) installs **QR se Print**, a normal Windows app (Electron) with a printer icon:
- **QR se Print** on the Desktop and in the Start menu opens the counter portal in its own window with its own taskbar entry.
- Closing the window keeps it in the system tray; the tray menu has Customer QR, change printer, agent log and Quit. Printing is done by the background agent, so it continues even when the window is closed.
- **Customer QR**, **change printer** and **open log** shortcuts are also in the Start menu; the agent starts automatically with Windows.
- Uninstall from Windows Settings > Apps. Source: `print-agent/app/` (built in CI by `app/build-app.js`).
