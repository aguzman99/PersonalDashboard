# Personal Dashboard

A phone-friendly dashboard for calendar items kept in a Google Sheet. You can view, add, edit and delete items, and it can sit on your iPhone Home Screen like an app.

- `index.html`, `style.css`, `app.js`: the dashboard page (hosted on GitHub Pages)
- `apps-script/Code.gs`: the bridge script that lives inside your Google Sheet
- `icons/`, `manifest.webmanifest`: the Home Screen icon and app settings

To try the page without a sheet, open it, tap the gear and enter `demo` as the Script URL (any access key). Demo changes aren't saved.

## Setup

### 1. Your sheet
Use one tab per year, named `2026`, `2027` and so on. Within the top 10 rows there's a header row with **Date**, **Day of Week**, **Event** (or **Item**) and **Notes**. The columns can be anywhere and in any order.

- When you add or delete an item, only those columns shift up or down. Anything beside them, such as the weekday lookup table in H:I, stays put.
- New rows copy the Day of Week formula from the row next to them.
- When you add an item for a year with no tab, the script copies the latest year tab, keeping its layout, and clears that copy's events.

### To-dos
To-dos live in their own **To Do** tab, with columns Task, Due, Done, Who, Repeat, Notes and Completed. The tab is created automatically the first time you add a to-do from the dashboard, or you can run **setupTodoTab** in the script editor to create it up front, with checkboxes and dropdowns.

- **Due** is optional. Overdue to-dos show in red.
- Ticking **Done**, on the dashboard or in the sheet itself, fills in **Completed**. Finished to-dos stay on the dashboard, crossed out, until the next day. They stay in the sheet as a history.
- **Repeat** (Daily, Weekly, Every 2 weeks, Monthly, Yearly): ticking one off adds a new row with the next due date. Unticking it removes that row again.
- **Who** (Alberto, Laurie, Both): set "I am" in ⚙️ to get a **Mine / All** switch. "Mine" shows your own to-dos, plus ones marked Both or left blank.

### 2. Add the script to your sheet
1. Open the sheet → **Extensions → Apps Script**.
2. Delete whatever is in `Code.gs`, paste in the contents of `apps-script/Code.gs`, then click **Save** (💾).
3. In the function dropdown at the top, choose **createAccessKey** and click **Run**.
   - Google asks for permission the first time: **Review permissions** → choose your account → **Advanced** → **Go to (project name)** → **Allow**. This lets *your own* script edit *your own* sheet.
4. Open **Execution log** at the bottom and copy the long access key. Keep it private, like a password.

### 3. Publish the script as a web app
1. Click **Deploy → New deployment**, then the ⚙️ next to "Select type" → **Web app**.
2. **Execute as:** Me. **Who has access:** Anyone.
   (Requests are still rejected without your access key. "Anyone" just means a Google sign-in isn't required, which doesn't work well from Home Screen apps.)
3. Click **Deploy** and copy the **Web app URL** (it ends in `/exec`).

### 4. Turn on GitHub Pages
In this repo on GitHub, go to **Settings → Pages**. Under "Build and deployment", set Source to **Deploy from a branch**, Branch to **main**, folder **/ (root)**, then **Save**. After a minute your site is at
`https://<your-username>.github.io/PersonalDashboard/`

### 5. On your iPhone
1. Open that link in **Safari**.
2. Tap the ⚙️ and paste the **Web app URL** and **access key**. Optionally add your name and turn on weather.
3. Tap **Share → Add to Home Screen → Add**.
4. Open it from the Home Screen icon and set it up again there: the Home Screen app keeps its own storage, separate from Safari's. If you turned on weather, allow location when asked.

## Themes
In ⚙️ → **Theme**, **Automatic** changes colours with the season:

| Dates | Theme |
|---|---|
| Dec 1–26 | Christmas |
| Dec 27 – Jan 31 | Winter |
| Feb 1–14 | Valentine's |
| Feb 15–28 | Winter |
| Mar–May | Spring |
| Jun–Aug | Summer |
| Sep 1 – Oct 14 | Autumn |
| Oct 15–31 | Halloween |
| Nov | Autumn |

You can also pick any theme to keep it fixed. Each theme has light and dark colours, which follow your phone's setting. Themes are defined in `themes.js`.

## Later

- **Updating the script:** after pasting new code, use **Deploy → Manage deployments → ✏️ → Version: New version → Deploy**. That keeps the same URL. Don't use "New deployment", which creates a new URL.
- **Adding a second person:** run `createAccessKey` again and give them the new key, plus the site link and Web app URL.
- **Revoking access:** run `revokeAllKeys`, then `createAccessKey`, and re-enter the new key on your devices.

## Privacy notes

- The page code is public (GitHub Pages), but it contains no data or keys.
- Your calendar data only goes from your sheet to devices that have the access key.
- The Script URL, key and a cached copy of your items are stored only on each device.
- Weather uses your approximate location (rounded to about 1 km) with the free Open-Meteo service.

## Troubleshooting

If the dashboard says **"the script didn't answer"**, open the Script URL in Safari as a regular page:

| What you see | Fix |
|---|---|
| `{"ok":false,"error":"Wrong access key"}` | The script works. Re-paste the URL in ⚙️. |
| A Google sign-in page or "You need access" | **Deploy → Manage deployments → ✏️**: set *Who has access* to **Anyone** (not "Anyone with Google account"), *Version* to **New version**, then **Deploy**. |
| "Script function not found: doGet" | Save the code, then redeploy with **New version** (as above). |
| "Authorization is required" | Run **createAccessKey** in the editor and approve the prompt. |
| "Page not found" | Copy the Web app URL again from **Deploy → Manage deployments**. |

## Publishing changes
GitHub Pages republishes automatically about a minute after a push to `main`. Before committing a change to `style.css`, `app.js` or `themes.js`, run `scripts/bump-version.sh`. It stamps a new version on those files' links in `index.html`, so phones load the new files instead of a cached copy.
