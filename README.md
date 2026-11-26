# Adpost4u Desktop Automation

Excel → Electron app → MongoDB → Playwright → Adpost4u → verification → MongoDB → Dashboard.

Electron + React (Vite, Tailwind 3, Lucide) + Node + Mongoose + ExcelJS + Playwright.
Everything runs inside the desktop app; there are no Python scripts or separate servers.

## 1. Install (Windows 10/11, PowerShell)

Prerequisites: Node.js 18+ (20/22 LTS recommended), MongoDB Community Server running as the
"MongoDB" service, MongoDB Compass (optional), VS Code.

```powershell
cd C:\Adpost4u-Desktop-Automation      # wherever you unzipped the project
npm.cmd install
npx.cmd playwright install chromium
Copy-Item .env.example .env
npm.cmd run check
```

`npm.cmd run check` must show all `[ OK ]`. If PowerShell blocks scripts, use `npm.cmd`/`npx.cmd`
(as above) or run once: `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned`.

## 2. Run

```powershell
npm.cmd run dev      # development: hot-reloading React inside Electron
npm.cmd start        # production-style: builds the UI once, then opens Electron
```

## 3. First-run walkthrough (do these in order)

1. **Settings → Database**: the sidebar should show a green "MongoDB · adpost4u_automation".
2. **Settings → Defaults**: set country, contact name, e-mail, phone (used when Excel cells are empty).
   **Settings → Image directory**: the folder holding the pictures named in your Excel "Images" column.
3. **Excel Import**: choose your `.xlsx`/`.csv`, check the column mapping and the validation column,
   then import. (`.xls` must be re-saved as `.xlsx`.)
4. **Listings**: review/edit rows.
5. **Automation → Inspect form** (IMPORTANT, first time only). A browser opens; log in if asked.
   The app saves a report of the real form fields (`logs\form-inspection-*.json`) + a screenshot.
   The default selectors are best guesses for the Osclass software the site uses and were **not**
   verified against the live form (category picker, image uploader and phone field are built by
   JavaScript). If something is wrong, put the right selector in **Settings → Selector overrides**, e.g.
   `{ "form": { "fileInput": ["#photos input[type=file]"], "contactPhone": ["#phone"] } }`.
6. Test with **one** listing first (set the others to Skipped, or import a 1-row file), press **Start**,
   and watch. Verify the result on the website. Then run the rest.

## 3b. reCAPTCHA and categories (important)

* The posting form has a **reCAPTCHA**. The app never bypasses it: for each listing it fills everything,
  brings the browser to the front, waits until YOU tick "I'm not a robot", then clicks **Publish** itself and
  verifies the result. If you don't solve it in time (Settings, default 240 s) the run pauses; nothing is posted.
* **Automation → Sync categories** (once): reads every category + subcategory from the live form. After that,
  Excel Import checks each row against them. Values that don't exist (e.g. `BUSINESS`) show up under
  **Fix categories**: pick the real category once and it is remembered. `FOR SELL` is already mapped to `For sale`.
* **Excel template** button (Excel Import page) creates an .xlsx with a Category drop-down and a Categories sheet listing every valid subcategory.

### Your Excel (listings-with-images.xlsx)

Columns are auto-detected (`Contact_No`, `Email_Id`, `Price `, `Image`, `Website` all map correctly). The site has no
"Bikes" subcategory: Vehicles contains Cars, Car Parts, **Motorcycles**, Boats - Ships, RVs - Campers - Caravans,
Trucks - Commercial Vehicles, Other Vehicles. `Bikes` is mapped to `Motorcycles` automatically (built-in alias); the
fixed Excel already says Motorcycles. Re-importing with "Update" changes the existing ads (matched by title + city + state),
failed ones go back to Pending, and no duplicates are created. Images are searched in Settings > Image directory,
then next to the Excel file (and its `images` folder).

## 4. How the automation protects you

* Only **Pending** listings run. **Success** listings are never re-submitted.
* A listing is marked **Success** only when the site shows a success message, or lands on a listing
  page that contains your title. Anything uncertain becomes **Failed** with the flag
  "may already be live" (⚠). Those are excluded from bulk retry, and single retry asks you to confirm.
* After the Publish button is clicked, the app never retries automatically.
* A crash mid-run marks the in-flight listing Failed + ⚠ on next start.
* Website rejections (validation errors) are saved verbatim and not retried automatically.
* Technical errors (timeouts, closed browser, upload failures) retry up to *Automatic retries*.
* Screenshots are saved to `screenshots\` on every error and shown in Submission History.
* CAPTCHA / OTP / 2-step logins are never bypassed: the app waits for you in the browser window.
* A delay (default 20 s, ±20 %) separates listings. Respect the site's terms of service.

## 5. Where things are stored

| What | Where |
|---|---|
| Listings, logs, history, settings | MongoDB `adpost4u_automation`: `listings`, `automation_logs`, `submission_history`, `application_settings` |
| MongoDB address | `.env` / `app-config.json` (never sent to the UI; shown masked) |
| Website password | encrypted with Windows secure storage (DPAPI) inside `application_settings`; or `.env` fallback |
| Login session | `browser-profile\` (so you stay logged in) |
| Logs / screenshots | `logs\`, `screenshots\` |

Packaged app: the same folders live in `%APPDATA%\Adpost4u Desktop Automation\`.

## 6. Build the Windows .exe

```powershell
npm.cmd run dist     # installer in release\   (or: npm.cmd run pack  for an unpacked folder)
```

This builds the UI, bundles Chromium into the app (`PLAYWRIGHT_BROWSERS_PATH=0`) and runs electron-builder.
The installed app reads `.env` from `%APPDATA%\Adpost4u Desktop Automation\.env` (optional) or the Settings page.

## 7. Troubleshooting

| Problem | Fix |
|---|---|
| Red banner "database is not connected" | Start the service: `Start-Service MongoDB` (Admin PowerShell); check Settings → Database. |
| `Cannot create symbolic link` during `npm run dist` | Run PowerShell as Administrator once, or enable Windows "Developer Mode". |
| Blank window in dev | Port 5173 busy. Close other Vite apps; the app requires exactly 5173. |
| `... not found on the page. Tried: ...` | Selector is wrong: run Inspect form, add a selector override. |
| `"X" is not an option in the Region dropdown. Available: ...` | Spelling differs from the site list (e.g. Odisha vs Orissa); fix the Excel cell. |
| Images fail with "Image file(s) not found" | Set Settings → Image directory, or use absolute paths / http(s) URLs in Excel. |
| "Could not confirm N image(s) uploaded" | Fix `uploadSuccess` selector via Inspect form, or set Image verification to lenient. |
| Listing stuck ⚠ "UNVERIFIED" | Open Adpost4u → My listings. If it's there, set the listing to Skipped; if not, press Retry and confirm. |

## 8. Project layout

```
electron/     main.js (window, security, shutdown) · preload.js (whitelisted bridge) · ipcHandlers.js
backend/      config · database · models · services · controllers · automation (Playwright) · utils
frontend/     React app (pages, components, layouts, services, hooks)
scripts/      check-setup.js
```

Security: contextIsolation on, nodeIntegration off, sandboxed renderer, whitelisted IPC channels,
validated payloads, trusted-sender check, CSP in production, file access limited to a file you picked
in the native dialog, credentials encrypted, secrets redacted from logs.

## 9. Known limitations

* `.xls` (old binary Excel) can't be read by ExcelJS: save as `.xlsx`. Images embedded *inside* the sheet are not extracted; use file names/paths/URLs.
* Selectors for images, phone and the success screen are unverified (see step 5).
* Pause takes effect between listings, not mid-form.
