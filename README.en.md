<h1 align="center">
  <a href="https://haoo-7.github.io/Obsidian-Dayline/"><img src="./assets/readme/dayline-mark.svg" width="112" alt="Dayline logo"></a>
  <br>
  Dayline Journal
</h1>

<p align="center">Turn your Markdown notes in Obsidian into a photo calendar and a searchable timeline.</p>

<p align="center">
  <a href="https://github.com/Haoo-7/Obsidian-Dayline/releases/latest"><img src="https://img.shields.io/github/v/release/Haoo-7/Obsidian-Dayline?label=release&color=047857&labelColor=454545&style=flat" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/Obsidian-1.5.0%2B-c2410c?style=flat&labelColor=454545" alt="Obsidian 1.5.0+">
  <img src="https://img.shields.io/badge/Desktop-Mobile-1d4ed8?style=flat&labelColor=454545" alt="Desktop and mobile">
</p>

<p align="center">
  <a href="https://obsidian.md/plugins?id=dayline-journal"><strong>Install</strong></a> ·
  <a href="https://haoo-7.github.io/Obsidian-Dayline/">Tour</a> ·
  <a href="./CHANGELOG.md">Changelog</a> ·
  <a href="./README.md">简体中文</a>
</p>

![July 2026 photo calendar beside a timeline showing two entries tagged #release](./screenshots/dayline-showcase-filters.png)

<p align="center">
  <a href="./showcase/README.md">Try the sample journal</a> ·
  <a href="./showcase/MEDIA_ATTRIBUTIONS.md">Photo credits</a>
</p>

## What you can do with Dayline

- **Find an entry by photo.** Select a picture on the calendar to open the original note. Switch to **Photo gallery** to browse by month or see all photos together.
- **Search by what you remember.** Search the text or narrow the timeline by date, source, mood, media, location or tag. Select a filter to edit it or click × to remove it.
- **Track your mood.** Run **Record current journal mood** in an entry. Choose one of five levels and add labels or a note. Open **Insights** to see your mood calendar and trends.
- **Revisit a memory.** Run **Open On This Day** to see entries and photos from this date in past years, or try **Random journal memory** to rediscover an old note.
- **Look back on your year.** Revisit a photo or entry from each month and save your writing stats and links to the originals in an editable Markdown report.

## Start with your daily notes

1. **Install and enable Dayline Journal.** In Obsidian, open **Settings → Community plugins → Browse**. Search for **Dayline Journal** by **Haoo**. Dayline runs on Obsidian 1.5.0 or later on desktop and mobile.
2. **Choose your folder.** Go to **Settings → Dayline Journal → Calendar and journal → Journal source directories**. Turn on **Follow core Daily Notes** to reuse the core plugin's folder, date format and template, or enter your own. The default path is `Calendar/Daily/YYYY-MM-DD.md`.
3. **Check the path preview and select Apply.** For a note at `Journal/2026/07/2026-07-20.md`, set the folder to `Journal` and the date format to `YYYY/MM/YYYY-MM-DD`. Dayline indexes the files where they are.
4. **Open an entry.** Run **Open Dayline** from the command palette, navigate to a month with entries and select a date. Select an empty date and confirm to create a note using your template.

On desktop, select the Dayline logo in the ribbon to open the calendar or timeline. On a phone, use the buttons at the top of the view to switch between them. You can also run **Open journal timeline** from the command palette.

**Try the example.** Copy the [Dayline Demo](./showcase/Dayline%20Demo) folder into a test vault and set the daily-note folder to `Dayline Demo/Daily`. Open July 2026 and filter the timeline by `#release` to find the entries from July 7 and 20.

<details>
<summary><strong>Manual installation, BRAT and migration</strong></summary>

- **Manual installation.** Extract [dayline.zip](https://github.com/Haoo-7/Obsidian-Dayline/releases/latest/download/dayline.zip) into `.obsidian/plugins/dayline-journal/` in your vault. Check that `manifest.json` sits directly in that folder, then reload Obsidian and enable the plugin.
- **BRAT.** Add `Haoo-7/Obsidian-Dayline` as a beta plugin in [BRAT](https://github.com/TfTHacker/obsidian42-brat), then enable Dayline Journal.
- **Migration.** If the new plugin folder has no `data.json`, Dayline looks for settings from an earlier `dayline` installation or Calendar Sidebar 1.x. Your notes and mood records stay in place.

</details>

## Make a year in review

Select a tag or turn on **Favorites only** in the timeline, then choose **Year in review** to review just those entries. Run **Year in review** from the command palette for the whole year.

- **Compare years.** Select the year to see entry counts and monthly activity across years. Pick a year to explore writing days, longest streak, favorites, photos and mood distribution. Several entries on the same date count as one writing day.
- **Revisit a month.** Each active month features an entry, favoring the one behind its gallery cover. Select a card to open the original note.
- **Create a Markdown report.** Choose **Create Markdown report** from the **···** menu at the top right. The editable note includes statistics, links to monthly memories and local photos. For example, the first report for 2026 goes to `Dayline Exports/Dayline 2026.md`. The next goes to `Dayline 2026-2.md`, preserving your edits.

## Add Dayline to a homepage or weekly note

Paste any of these blocks into a Markdown note. In Live Preview and Reading view, they show **writing stats**, **memories from past years** and the **annual mood calendar**, respectively.

````markdown
```dayline-stats
```

```dayline-on-this-day
limit: 3
showCover: true
```

```dayline-heatmap
```
````

`limit` sets the number of memories and defaults to 3. Set `showCover: false` to hide photos. The heatmap follows the current year. Add `year: 2025` inside the block to pin a year.

## Notes, data and privacy

- **Journal entries** live in your Markdown files. Dayline stores mood records in `Calendar/journal-metadata.json` by default. Enable mood mirroring to also update the `mood` and `mood_labels` properties when you save a mood.
- **Weather** is off by default. When enabled, Dayline sends the configured coordinates to [Open-Meteo](https://open-meteo.com/) and caches snapshots in the plugin's `data.json`. On mobile, tapping **Locate** next to **Use current location** reads your location once and rounds the coordinates to two decimal places.
- **Photo location** has two independent settings, both off by default. **Save photo location to note** writes EXIF coordinates from newly added photos to note properties. **Resolve GPS locations** sends coordinates to OpenStreetMap Nominatim to look up place names.

<details>
<summary><strong>Missing entries? Check folders, dates and imports</strong></summary>

- **Folders and templates.** Leave the folder blank or enter `/` for the vault root. With the default date format, a root folder indexes top-level files only. Custom date formats must match the path. Choose a Markdown template in your vault or leave it blank. Following core Daily Notes requires the core plugin to be enabled.
- **Imports.** Use [Day One Importer](https://github.com/MarcDonald/obsidian-day-one-importer) or [Obsidian Importer](https://github.com/obsidianmd/obsidian-importer) to convert journal exports to Markdown. Add the output folder under **Journal source directories**.
- **Dates.** External sources can use a custom date field, `date`, `creationDate` or a filename starting with a date. Check **Advanced → Calendar and journal → Journal tools** for entries with missing or invalid dates.

</details>

<details>
<summary><strong>Settings and data maintenance</strong></summary>

Open **Settings → Dayline Journal**. New installations follow the system language.

| Section | What you can change |
| --- | --- |
| **General** | Language, first day of the week, onboarding tour and automatic release notes. |
| **Calendar and journal** | Journal sources, seven-day mood trend, timeline titles, mood dots or bars, filled days and same-day entry counts. With weather enabled, choose whether to show the card, location and date icons. |
| **Mood** | Mirror moods to note properties, set a reminder for days you haven't written and recover orphaned mood records. |
| **Weather** | Enter coordinates, choose units and card fields, or enable automatic fetching. Historical data depends on archive coverage. |
| **Media metadata and privacy** | Show EXIF, save photo locations, look up place names and cache image previews. |
| **On This Day** | Place the shortcut in the weather card or header, or hide it. Use the note body, a property or a template for excerpts, or hide excerpts. |
| **Support** | Check for updates and read release notes. You can also run **Show release notes** from the command palette. |

Expand **Advanced** for more options.

- **Calendar and journal.** Choose which images supply thumbnails and inspect external import folders.
- **Weather.** Adjust the time zone and cache lifetime, or fetch missing historical weather. The cache lasts two hours by default.
- **Media metadata and privacy.** Desktop writes HEIC/HEIF thumbnails and photo previews to the **Image cache folder**, which defaults to `.dayline/thumbs`. Phones and tablets read synced thumbnails. For Obsidian Sync, choose a visible folder that syncs to your other devices. Clear the folder setting to disable the disk cache.
- **Data and maintenance.** Change the mood metadata path, export CSV or JSON, back up and restore moods, check data integrity or import moods from note properties.

</details>

## Development and feedback

```bash
npm install
npm run typecheck
npm test
npm run build
```

The build bundles `src/main.ts` into `main.js` at the repository root. Run `npm run package:release` and `npm run verify:release:zip` when preparing a release.

[Report an issue](https://github.com/Haoo-7/Obsidian-Dayline/issues) · [Changelog](./CHANGELOG.md) · [MIT license](./LICENSE) · [Third-party notices](./THIRD_PARTY_NOTICES.md)

## Support Dayline

If Dayline helps you keep a journal, star the project or buy the author and the cat a coffee via [Ko-fi](https://ko-fi.com/E1V228F6CK), [Afdian](https://afdian.com/a/Haoo7) or WeChat.

<details>
<summary>WeChat</summary>

<img src="./assets/readme/sponsor-wechat.jpg" width="240" alt="Haoo's WeChat appreciation code">

</details>
