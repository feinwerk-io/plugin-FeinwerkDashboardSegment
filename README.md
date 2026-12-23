# Feinwerk Dashboard Segment

Choose and persist a **Matomo segment per dashboard widget**, with a dashboard-wide default
that individual widgets can override or opt out of.

Matomo applies the segment chosen at the top to **every widget**, and comparing several segments
always affects the whole dashboard, too. That makes mixed dashboards impossible, for example an "LLM
/ AI analysis" dashboard where most widgets should use an *AI Referrer* segment, but the AI‑chatbot
widgets must show **all** data (they have no AI referrer by definition). Feinwerk Dashboard Segment
fixes that.

> Dashboard sharing is now a separate free plugin, **Feinwerk Dashboard Sharing**. Install it if you want
> to share dashboards.

## Description

Matomo dashboards apply one segment and one time range to every widget. Feinwerk Dashboard Segment gives each
report table its own, so a single dashboard can compare audiences and periods side by side.

**What you can do**

- **A segment per widget:** open the segment menu in the widget header and choose any saved segment of the website.
  A search field helps with long lists, and "New segment" opens Matomo's segment editor.
- **Ready-made segments to start with:** a website without saved segments offers mobile visitors, returning visitors,
  visitors from search engines and, from Matomo 5.5 on, visitors from AI assistants. One click creates the segment in
  Matomo and uses it.
- **A time range per widget:** give a widget a period of its own: today, yesterday, the last 7, 30 or 90 days, this or
  last week, month or year, independent of the date chosen for the dashboard.
- **The same report twice:** the copy symbol next to a segment or a time range in the menu adds a copy of the widget with
  it right below, for example mobile visitors next to all visits or last month next to this month.
- **Two audiences in one table:** "Compare with a segment" in the segment menu puts a second segment into the same report
  table, row by row, for example mobile visitors against all visits. Only this widget compares, the rest of the dashboard
  stays as it is.
- **One default for the whole dashboard:** a segment chosen with the "Default segment" button in the bar at the top,
  next to the date, filters the entire dashboard. Single widgets can keep a segment of their own or show all data.
- **Always visible:** a small bar under the widget title shows the active segment and time range; "×" removes them.
- **Remembered:** choices are stored per user, dashboard and website and come back every time the dashboard opens.
- **From website to website:** where a dashboard has no settings for a website yet, the menu of the "Default segment"
  button copies them from another website with one click and names the segments that do not exist there.

**Which widgets support it:** report tables (for example Channel Types, Pages or Countries) get their own segment and
time range. Graphs, sparklines, overview and real-time widgets, the Visitor Map and widgets of other plugins that load
their data in the browser follow the segment of the dashboard instead and show no buttons.

**Get started:** open a dashboard and use the segment button in a widget header.

**Nothing changes until you choose.** Without a choice, dashboards behave exactly like standard Matomo, and public
dashboards for anonymous visitors keep working as before. Shared dashboards of Feinwerk Dashboard Sharing take the
segments and time ranges along.

Works with Feinwerk Dashboard Sharing (free): share a dashboard, and your colleagues get its segments too.

**More Plugins for Matomo by Feinwerk:** install [Feinwerk Connector](https://plugins.matomo.org/FeinwerkMarketplaceConnector)
from the Matomo Marketplace to discover, install and update all Feinwerk plugins, free and paid, right in your Matomo.
Documentation: [plugins.feinwerk.io](https://plugins.feinwerk.io/en/plugins/FeinwerkDashboardSegment).

## Features

- **Per‑widget segment**: pick a saved segment for any individual widget from a control in its
  header.
- **Default segment**: set one for the whole dashboard; widgets use it.
- **Three states per widget**: inherit the default · a specific segment · **No segment (all data)**,
  which wins even over the default segment.
- **Per instance**: the *same* widget can appear twice on a dashboard with *different* segments
  or time ranges (useful for side‑by‑side comparison).
- **Compare with a segment**: a report table shows two segments row by row, for this widget only; a chip under its title
  names the second segment, its **×** ends the comparison.
- **Per site**: segments are chosen and applied separately for each site; only the current site's
  saved segments are offered and applied.
- **Per‑widget time range**: optionally give a widget its own period/date (e.g. *Last 30 days* or
  *Last month*) independent of the dashboard's range.
- **Copy from another website**: a dashboard without settings for a website takes over the default segment, the segments,
  comparisons and time ranges it has for another one.
- A small **bar under the widget header** shows the active segment, comparison and time range, each with a **×**
  to remove it (back to the segment / the time range of the dashboard).

Precedence: `per‑widget setting (report tables)  >  segment picked at the top or given by the link  >  default segment of the dashboard  >  the segment you had before`.

## How it works

The plugin only adds to Matomo. It does not change Matomo's own files or the bundled Dashboard
plugin, so Matomo updates keep working:

- Each widget on a dashboard remembers its own segment and time range. If you add the same widget
  twice, each copy keeps its own choice.
- The **default segment** sets Matomo's normal segment while the dashboard is open, without
  reloading the page, so every widget follows it, including graphs and the Live! widget. When you
  leave the dashboard, the segment you had before comes back. A segment you picked at the top on the dashboard goes
  along instead; the menu of the button also takes you back to the default.
- What you open from a row of such a report table (row evolution, transitions, page performance, segmented visitor log)
  shows the segment and time range of its widget. Page overlay is a page of its own for the current month. The
  transitions window leaves out the share of all page views where its widget has other settings than the page, and its
  export is Matomo's own: it uses the date of the page and no segment.
- A comparison uses Matomo's own comparison of segments, for the request of this one widget. A comparison made at the top
  of the page still applies to all other widgets. In this widget its own segment to compare with takes the place of the
  segments compared at the top; time ranges compared there stay, unless it has a time range of its own. Where both sides are the same segment, the table shows no
  comparison.
- Copying settings from another website never replaces any: the entry shows only while the dashboard has none for the
  website. Segments that are not saved for the website are left out and named, a comparison stays behind together with
  the widget's own segment, and everything else is copied. Later changes on
  one website do not reach the other.
- Your choices are stored per user, dashboard and website in the plugin's own database table
  `dashboard_widget_settings`.
- The picker lists the saved segments of Matomo's segment editor, grouped as Matomo's own segment selector shows
  them. When a saved segment's conditions change in Matomo's segment editor, the widgets and defaults that use it
  follow; a widget whose segment was deleted says so ("Mobile visits (deleted)").
- Matomo's "Copy dashboard to user" takes the segments, comparisons, time ranges and default segment of the dashboard
  along.

To create a **new** segment, use Matomo's normal segment editor ("New segment" in the menu opens it); it then appears
in the per‑widget picker. On a website without saved segments the menus also offer ready-made ones, for users who may
create segments. A click creates the segment for this website as your own; you can change, share or delete it in
Matomo's segment editor like any other. Where Matomo computes reports by cron job only, its numbers appear after the
next run; until then Matomo says so at the top of the page.

## Requirements

- Matomo 5.x
- PHP 8.1 or newer
- The bundled **Dashboard** and **SegmentEditor** plugins (active by default).

Available in English, German, French, Spanish and Italian.

Matomo 6: version 6.x. Matomo 5: version 5.x.

## Installation

1. Copy this folder to `plugins/FeinwerkDashboardSegment` in your Matomo installation.
2. Activate it: **Administration → Plugins →** `FeinwerkDashboardSegment` **→ Activate**, or on the CLI:
   ```
   ./console plugin:activate FeinwerkDashboardSegment
   ./console core:clear-caches
   ```
   Activation creates the `dashboard_widget_settings` table.

### Upgrading from `DashboardSegment`

Up to version 0.4 this plugin was called `DashboardSegment`. Install and activate
`FeinwerkDashboardSegment`: it takes over all widget segments and removes the old plugin automatically.
Do not uninstall `DashboardSegment` yourself.

## Usage

1. Open a dashboard.
2. Use the **segment button** in a widget's header to pick a segment, "No segment (all data)", or
   "Use dashboard segment". "Compare with a segment" below the list adds a second one. The calendar button next to it gives the widget a time range of its own.
3. Use the **Default segment** button in the bar at the top, next to the date, to set a default for the whole
   dashboard.
4. Switch sites to manage each site's selection independently. On a website where the dashboard has no settings yet, the
   menu of the **Default segment** button copies them from another website.

## API

Everything the buttons do is also available through Matomo's HTTP API (module `FeinwerkDashboardSegment`), for
scripts and AI assistants. Every call works on the calling user's own dashboards and needs view access to the website.
A widget is addressed by its instance id, the value `dsSegId` that the plugin stores in the widget's parameters in the
dashboard layout (`Dashboard.getDashboards`). `idDashboard` is the dashboard number from `Dashboard.getDashboards`.

Read the settings of a dashboard (its default segment and each widget's own segment, comparison and time range):

    index.php?module=API&method=FeinwerkDashboardSegment.getWidgetSettings&idDashboard=1&idSite=1&format=json&token_auth=...

Give a widget a segment of its own (`__none__` shows it without any segment, an empty value lets it follow the
dashboard again):

    index.php?module=API&method=FeinwerkDashboardSegment.setWidgetSegment&idDashboard=1&idSite=1&widgetUniqueId=imwtkmv6645rkow&segment=deviceType%3D%3Dsmartphone&format=json&token_auth=...

Compare a widget with a second segment (`__none__` for all visits, an empty value ends the comparison):

    index.php?module=API&method=FeinwerkDashboardSegment.setWidgetComparison&idDashboard=1&idSite=1&widgetUniqueId=imwtkmv6645rkow&segment=deviceType%3D%3Dsmartphone&format=json&token_auth=...

Give a widget a time range of its own (`period` day, week, month, year or range; `date` today, yesterday or
YYYY-MM-DD, also lastWeek for week, lastMonth for month and lastYear for year, for range lastN, previousN or two dates
separated by a comma; an empty `period` removes it):

    index.php?module=API&method=FeinwerkDashboardSegment.setWidgetPeriod&idDashboard=1&idSite=1&widgetUniqueId=imwtkmv6645rkow&period=range&date=last30&format=json&token_auth=...

Set the segment a dashboard opens with (`__none__` for all data, an empty value removes it):

    index.php?module=API&method=FeinwerkDashboardSegment.setDashboardDefaultSegment&idDashboard=1&idSite=1&segment=deviceType%3D%3Dsmartphone&format=json&token_auth=...

List the other websites the dashboard has settings for, and copy the settings of one of them to a website without any. The
answer says how many widgets got settings, whether there is a default segment now, and which segments were left out
because the website does not have them:

    index.php?module=API&method=FeinwerkDashboardSegment.getWebsitesWithSettings&idDashboard=1&idSite=2&format=json&token_auth=...
    index.php?module=API&method=FeinwerkDashboardSegment.copySettingsFromWebsite&idDashboard=1&idSite=2&fromIdSite=1&format=json&token_auth=...

Invalid periods, dates and widget ids answer with HTTP 400 and name the parameter and the allowed forms; a setting that
belongs to another user answers with HTTP 409. The saved segments to choose from come from Matomo's own
`SegmentEditor.getAll` (`SegmentEditor.add` creates one), the dashboards with their widgets from `Dashboard.getDashboards`; add `filter_limit=-1` to both
calls, because Matomo otherwise returns only the first 100 entries of a list.

## Known limitations / roadmap

- **The default segment filters the whole dashboard**, including reactive / live widgets
  (evolution graphs, KPI / single‑metric widgets, sparklines, the **Live!** widget, the visitor
  map). Opening a dashboard with such a default from the menu activates it as Matomo's **global**
  segment (it also shows in the native segment selector) and restores your previous segment when you
  leave the dashboard. A segment you pick at the top while you are on the dashboard wins, also after a
  reload, until you open the dashboard from the menu again, and goes along when you leave. (A segment
  that another dashboard, opened before in the same tab, has as its default does not count as your pick.) What
  remains impossible for an additive plugin is a **per‑widget** segment
  *exception* on those reactive widgets: they follow the segment of the dashboard, so their per‑widget
  pickers stay hidden. Per‑widget overrides still apply to the standard server‑rendered report
  widgets (the majority).
- **Links and bookmarks keep their segment:** where the address of a dashboard contains a segment, the dashboard opens
  with it instead of its default, also from the link "View dashboard for this segment" in Matomo's list of segments. The
  menu of the "Default segment" button takes you back to the default, and so does a click on the dashboard in Matomo's
  menu. An address without a segment opens with the default.
  - Matomo writes the segment at the top into the address: a bookmark made while the default was at the top keeps that
    segment, even if you change the default later.
  - If the same segment is at the top already when you open the link in that tab, or another dashboard opened in that tab
    has it as its default, the link looks like a click in the menu, and the default applies.
  - Every Matomo user has dashboards of their own: a colleague who opens your link sees their own dashboard with the
    segment.
- The segment you had before a dashboard with a default is remembered per browser tab. Opening such a dashboard from a
  bookmark in a new tab has nothing to come back to: the default then stays at the top after you leave.

## Installing the Feinwerk Connector

The free Feinwerk Connector installs, updates and licenses Feinwerk plugins inside Matomo. The easiest way to get it is
the Matomo Marketplace. While it is not active, super users also find a section "Feinwerk Plugins" in Matomo's
Administration with the entry "Install Feinwerk Connector" ("Activate Feinwerk Connector" when its files are already
there). One click installs it from the Matomo Marketplace and activates it; as with every plugin install, Matomo first
asks for your password. Where Matomo cannot install from its Marketplace (Marketplace, internet features or plugin
administration switched off), the page explains the manual way instead. In Matomo for WordPress the connector is
installed as a WordPress plugin through Matomo Analytics, Marketplace. The connector needs PHP 8.1. Nothing is
downloaded before you click. To hide the entry, add to `config/config.ini.php`:

    [FeinwerkDashboardSegment]
    connector_installer = 0

The same line in the section `[FeinwerkMarketplaceConnector]` hides it for all Feinwerk plugins.

## Privacy

- The plugin stores only what you choose in its controls: per Matomo user, dashboard and website the segment, the
  segment to compare with and the time range of a widget, and the default segment of the dashboard. It stores no visitor data of its own.
- In your browser the plugin keeps the segment at the top and the one to come back to until you close the tab, and a
  note of the dashboards you opened from the menu in a new tab (it counts for two minutes). When the page loads again
  after a ready-made segment became the default, a notice waits there for that moment. It sets no cookies.
- On its own the plugin loads nothing from other servers and sends no data anywhere, and it shows no advertising or
  feedback questions on the dashboard. Only if you install the Feinwerk Connector from its page in the administration
  does Matomo download it from the Matomo Marketplace.
- Removing a dashboard, a website or a Matomo user removes the settings that belong to it. Uninstalling the plugin
  removes its table. Segments created with one click are ordinary Matomo segments of yours and stay.

## License

GPL v3 or later.

## Author

Peter Boehlke, [Feinwerk.io](https://feinwerk.io) · support@feinwerk.io
