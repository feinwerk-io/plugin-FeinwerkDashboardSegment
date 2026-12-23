# Changelog

## 5.9.0

- "Compare with a segment" in the segment menu of a report table: the table shows two segments row by row, for example
  mobile visitors against all visits, while the rest of the dashboard stays as it is. A chip under the widget title names
  the second segment and ends the comparison. It is remembered like the segment and goes along when the widget is copied
  and when the dashboard is copied or shared.
- Segments and time ranges from another website: where a dashboard has none for a website yet, the menu of the "Default
  segment" button copies those of another website, with the default segment and the comparisons. Segments that are not saved
  for the website are left out and named.
- The tooltip of a button no longer lies over the menu it has opened, and the frame around the chosen row of a menu is easier
  to see in dark mode.
- API: `setWidgetComparison`, `getWebsitesWithSettings` and `copySettingsFromWebsite`; `getWidgetSettings` returns
  `compareSegment` for each widget.

## 5.8.1

- Row evolution, transitions and page performance, opened from a report table with a segment or a time range of its own,
  now show the numbers of that table. They used the segment and the date at the top of the page before. This also holds
  for a table set to "No segment (all data)", for the rows of compared segments and after the page is loaded again with the
  window open.
- A widget with a segment of its own whose value contains a plus sign, for example the page title "A+B", now shows the
  numbers of that segment. The plus sign was read as a space before. Where Matomo computes reports when they are opened, it
  may have kept those numbers: `./console core:invalidate-report-data --dates=FIRST,LAST --segment="NAME OF THE SEGMENT"`
  has it compute them again.

## 5.8.0

- Ready-made segments for a website that has none yet: the menus offer mobile visitors, returning visitors, visitors from
  search engines and, from Matomo 5.5 on, visitors from AI assistants. One click creates the segment in Matomo, as your
  own, and uses it for the widget, the copy or the dashboard. They show to users who may create segments, until the website
  has other segments. Where Matomo computes reports by cron job only, a notice says that the figures follow with the next
  archiving run.
- New time ranges for a widget: the last 90 days, last week, last month and last year. "Last month" beside "This month" takes
  two clicks: the copy symbol next to a time range in the menu adds a copy of the widget with it, and "Add a copy with
  another time range" does the same by keyboard and on touch screens.
- The time ranges in the menu stand in the order of Matomo's own date picker, with a thin line between the groups.
- On touch screens the copy symbols are gone from the menus: a finger met them by mistake. "Add a copy with another segment"
  below the list does the same. The search field no longer opens the keyboard over the list.
- The "Default segment" button has a symbol of its own, a pin, so it no longer looks like Matomo's segment selector beside it.
- The menu of the default segment says how a report table gets a segment of its own. "Add a copy with another segment" shows
  only where there is a segment to choose.
- Notices put the name of a segment in quotation marks, and longer names fit into the bar under the widget title.
- API: `setWidgetPeriod` takes `lastWeek` (week), `lastMonth` (month) and `lastYear` (year) as `date`.

## 5.7.0

- When the conditions of a saved segment are changed in Matomo's segment editor, the widgets and default segments that use
  it follow. A widget whose segment was deleted says so ("Mobile visits (deleted)", with a warning symbol), and its menu
  shows that segment as the current choice.
- Matomo's "Copy dashboard to user" takes the segments, time ranges and the default segment of the dashboard along.
- The segment menus group the segments as Matomo's segment selector does: your own first, then the ones shared with you.
  Super users see the private segments of other users in a group of their own, with the author in the tooltip.
- The menus have the look of Matomo's own dropdowns, and the buttons in the widget header stay while their menu is open.
- "Use dashboard segment" names the segment it stands for right now. The menu for a copy offers it too when the original
  has a segment of its own: the copy then follows the dashboard.
- While another segment is chosen at the top, the menu of the "Default segment" button starts with the way back to the
  default, by its name ("Back to Mobile visits"). As long as no widget has a segment or time range of its own, the menu
  mentions that widgets can have one.
- A time range set through the API that is not in the menu, for example a fixed month, shows in the bar of the widget with
  its dates. The menu marks it as the current choice, and a copy of the widget keeps it.
- Segment names in widget headers stay inside narrow widgets: a long name ends with an ellipsis, the full name is in its
  tooltip. The text of these labels is a little larger.
- Together with Feinwerk Dashboard Sharing from version 5.5.0 on, a subscribed copy picks up changed segments and time
  ranges every time it is opened; only the widgets whose settings changed load again.
- Faster: the list of saved segments is loaded once per page instead of on every dashboard, and changing the default
  segment no longer reloads widgets whose data stays the same.
- A widget with a time range of its own no longer takes part in a comparison of periods chosen at the top: it compared,
  for example, 30 days with a single day. The comparison of segments stays.
- If the list of saved segments cannot be loaded, the menus say so and try again when you open them, instead of saying
  that there are no saved segments.
- A dashboard exported with Matomo's "Export as widget" shows no buttons of the plugin, as nothing could be saved there.
- API: `idDashboard` below 1 and widget ids made of digits only are refused with HTTP 400, naming the parameter.
- The notice for super users that dashboard sharing moved to Feinwerk Dashboard Sharing in October 2026 is gone.
- The page for installing the Feinwerk Connector offers the install again where the connector's files cannot be read.
- Spanish: "widget", as in Matomo itself.

## 5.6.0

- A link or a bookmark to a dashboard keeps its segment: where the address contains a segment, the dashboard opens with
  it instead of its default segment. The menu of the "Default segment" button leads back to the default.
- The same holds for Matomo's own link to the dashboard in the list of segments, and for a segment you picked at the top
  before you reload the page.
- Opened from the menu, a dashboard starts with its default segment as before, also in a new tab. A click on the
  dashboard that is already open now brings its default back as well.
- "New segment" in the menu of a widget or of the default segment: the saved segment now really goes to that widget or
  becomes the default. Until now Matomo saved it, but nothing happened on the dashboard.
- The Matomo Marketplace page has new screenshots.

## 5.5.0

- The button in the bar at the top is now called "Default segment", and the choice in a widget's menu "Use dashboard
  segment": a segment picked at the top applies to these widgets as well. Without a default it says "No default segment".
- Where the bar at the top is tight, the button shows the word "Default" instead of repeating the segment's name, which
  Matomo's own segment selector next to it shows already. Where the two differ, the name stays as long as there is room.
- Where another segment than the default is chosen at the top, the menu of the button names it first and has a link back
  to the default segment.
- A segment you pick at the top on a dashboard with a default segment goes along when you leave the dashboard. Without
  such a pick the segment from before comes back, as until now.
- The segment menu of a widget has a copy symbol next to each segment: it adds a copy of the widget with that segment
  right below it.
- Together with Feinwerk Dashboard Sharing the buttons in the bar at the top keep their full labels where there is room.
- The button on the page for installing the Feinwerk Connector has more contrast, in light and dark mode. After an
  activation that failed, the page shows the actual state.
- French: a no-break space before colons and other double punctuation marks.
- Browsers without support for mixed colors show all colors of chips and menus.

## 5.4.2

- Fixed: after a click on a dashboard in the menu its widgets could stay empty for 10 seconds and then load without the
  dashboard's default segment. They now load right away, with the default segment and their own settings.
- Fixed: a widget no longer stays empty when a request gets lost on the way (an interrupted connection, a blocked
  request). It loads after a few seconds at most.
- Fixed: a segment or time range picked right before leaving a dashboard is now stored. If the connection is lost while
  saving, a message says so.
- Fixed: a segment you pick at the top while a dashboard is still loading stands, also on a dashboard with a default
  segment.
- Fixed: going from a shared copy to a dashboard of your own could load its widgets twice or even show them twice.
- Fixed: together with some other plugins, a click on a report could lead back to the dashboard just left when that had
  a default segment.
- Opening a dashboard sends one request for the list of segments instead of one per widget.

## 5.4.1

- The "Dashboard segment" button is reached with the Tab key among Matomo's own controls at the top. Its label also
  shortens correctly once Matomo shows its "Manage Dashboard" button after the dashboard has loaded.
- Fixed: leaving a dashboard with a default segment did not always bring back the segment you had before: after
  reloading the dashboard, after picking a segment by hand between two such dashboards, or after creating the default
  with "New segment". Now it does. A page you open with its own segment (a bookmark, a typed address) keeps it.
- Fixed: on a dashboard with a default segment, a segment you pick at the top now applies to all widgets; report tables
  kept the default before. A widget's own segment still applies.
- Fixed: a menu left open while switching to another dashboard could save its choice to the new dashboard; it now
  closes.
- API: an empty or missing `segment`, `period` or `date` removes the setting, as documented (Matomo refused empty values
  before). A segment sent URL-encoded as a whole is stored like any other. A date or period Matomo cannot show, a widget
  id longer than 255 characters and the reserved id `__dashboard_default__` answer with HTTP 400, and date errors name
  the allowed forms.
- Fixed: on a slow server a dashboard with a default segment could load every widget twice, first without the default
  segment. The widgets now wait until the dashboard's settings are known and load once.
- Fixed: segment names with special characters such as ">" or "&" showed as "&gt;" or "&amp;" in the plugin's menus, in
  the bar under a widget's title and on the "Dashboard segment" button.
- Feinwerk Connector installer: screen readers hear that the connector is being installed or activated after the click.

## 5.4.0

- Fixed: a widget set to "No segment (all data)" showed the segment of the dashboard (its default segment, or the one
  chosen at the top) instead of all data. It now shows all data, also after sorting or paging its table.
- A widget set to "No segment (all data)" says so in the bar under its title, in a plain outline, so filtered and
  unfiltered widgets are told apart at a glance.
- "×" on a segment in the bar under a widget's title now goes straight back to the dashboard default, as it does for a
  time range. "No segment (all data)" is chosen in the menu.
- The time range in the bar under a widget's title shows its dates as a tooltip; "Last 30 days" and the other choices
  count from today.
- In a widget's header the segment and time range buttons come first, Matomo's own buttons after them, with close last.
- The "Dashboard segment" button in the top bar shows only its icon and the segment name when its label would otherwise
  push the bar into a second row; the label stays in the tooltip. Together with Feinwerk Dashboard Sharing, both
  plugins decide this together.
- The segment and time range menus also work in a maximised widget, and "New segment" is reached with the arrow keys.
- A segment made with "New segment" in a widget's menu goes straight to that widget (from the "Dashboard segment" menu:
  to the dashboard default), and a short note confirms it; the segment at the top stays as it was.
- New in a widget's segment menu: "Add a copy with another segment". The copy appears right below the original with the
  segment you pick (and the original's time range), to compare audiences side by side. It also works from a maximised
  widget.
- Where room in the top bar is short, the "Dashboard segment" button first says "Default:" before it shows only the
  name, and it uses the short label on phones.
- The segment menu says so when the website has no saved segments yet, and the segment search when no segment matches; "×" in the bar under a widget's title is easier to hit; the bar
  lines up with the widget's title; the menus say "Use dashboard default" and "Use dashboard time range"; the plugin
  list shows a description that says what the plugin does.
- API: every method describes what it does, each parameter with its allowed values and what it returns, and the README
  has an "API" section with one example call per method.
- The segment and time range buttons appear only on widgets that can use them: Matomo's report tables. Widgets of other
  plugins that load their data in the browser, such as those of Feinwerk Live Dashboard, no longer show them.
- Keyboard and screen readers: the segment and time range buttons in a widget's header are reached with the Tab key
  like Matomo's own buttons next to them and are read out by name. All three menus (a widget's segment and time range,
  the dashboard segment at the top) work with the arrow keys, Enter and Escape and give the focus back to their button;
  the search field has a label, and Enter picks the only match. Only one menu is open at a time. Screen readers also read
  what a segment or time range under a widget's title stands for, with its dates.
- On older Matomo 5 versions the "Dashboard segment" button puts its icon after the text, like the controls next to it.
- The menus stay inside the window, also for widgets in the right column and on phones.
- Long segment names that are cut show their full name as a tooltip, in the bar under a widget's title and on the
  "Dashboard segment" button, which now also fits on phones with a long name.
- Feinwerk Connector installer: the button shows that Matomo is working and takes no second click. An older connector
  that does not fit this Matomo is updated instead of activated. If Matomo asks for your password first, the page asks
  for one more click instead of showing an error. The page tells the browser its language, and the "Feinwerk Plugins"
  menu shows its icon.

## 5.3.1

- The Feinwerk Connector page also opens from administration pages without a selected website. Where plugin
  administration is switched off, it shows the command that activates the connector.

## 5.3.0

- New: while the free Feinwerk Connector is not active, super users find "Feinwerk Plugins", "Install Feinwerk
  Connector" in Matomo's Administration. One click installs it from the Matomo Marketplace and activates it, after
  Matomo's password check; where Matomo cannot install from its Marketplace, the page explains the manual way.
  `connector_installer = 0` in `[FeinwerkDashboardSegment]` hides the entry.
- The plugin now speaks French, Spanish and Italian as well.

## 5.2.0

- The dashboard default segment is now a button in the bar at the top, next to the date and Matomo's segment
  selection ("Dashboard segment: ..."), instead of a line above the widgets.

## 5.1.1

- The demo link on the Matomo Marketplace page opens the demo again.

## 5.1.0

- Each Matomo user now keeps their own widget segments and time ranges on every database: an update makes the plugin
  compare stored logins exactly. Before, of two users whose logins differ only in case (such as "Anna" and "anna") only
  the first could save a setting for the same widget. Settings stored under a login typed in another case (for example
  a dashboard copied to "BOB" for the user "bob") move to that user.
- The plugin's API refuses invalid input (an empty widget, a date or time range Matomo cannot show, a website number of
  0) with an error (HTTP 400) instead of storing it, and a setting that belongs to another user with HTTP 409.
- The README has a new section on privacy, and the Matomo Marketplace page has new screenshots and a demo link.

## 5.0.3

- Fixed: on some databases two Matomo users whose logins differ only in case (or, depending on the database, in
  letters such as "ß" and "ss") could see, change or remove each other's widget segments and time ranges on a
  dashboard with the same number. Logins are now compared exactly.

## 5.0.2

- Without a dashboard default segment, the control above the widgets now says "No default (segment chosen at the top)"
  instead of "Inherit dashboard default".
- The "New segment" link in the segment menu shows Matomo's plus icon. Before, browsers without an emoji
  font showed an empty box there.

## 5.0.1

- Fixed: when Feinwerk Dashboard Sharing is installed but not active, the hint for super users asks to activate it
  instead of installing it.
- Removed again: the feedback question below the dashboard default segment and the tips from Feinwerk (the line below
  the default segment, the banner on the start page of the administration and the boxes on the Campaigns, Ecommerce
  overview and Goals overview reports) that 5.0.0 added.

## 5.0.0

- New: below the dashboard default segment you can tell us with thumbs up or down whether your widgets show the right
  segment, and "Support" opens the Feinwerk contact form. Your Matomo server sends the answer with the plugin and Matomo
  version, the browser and the interface language, nothing else. `feedback = 0` in `[FeinwerkDashboardSegment]` switches
  it off.
- New: tips from Feinwerk for admins and super users: one line below the dashboard default segment, one banner on the
  start page of the administration and one box at the end of the Campaigns, Ecommerce overview and Goals overview
  reports. "×" hides a tip for 30 days; nothing is loaded from outside. `promotions = 0` in
  `[FeinwerkDashboardSegment]` switches them off, in `[FeinwerkMarketplaceConnector]` for all Feinwerk plugins.
- Version numbers now follow Matomo: 5.x for Matomo 5 (this release follows 0.7.2), 6.x for Matomo 6.
- Needs PHP 8.1 or newer, like the other Feinwerk plugins.

## 0.7.2

- Opening a dashboard with a default segment, or leaving it again, now loads each widget once when that changes the
  segment you see. Before, every widget was requested twice, which put extra load on the Matomo server.

## 0.7.1

- Fixed: a segment you pick at the top while a dashboard is still loading now stays. Before, the dashboard default (or
  your previous segment) could replace it once the dashboard had loaded.
- Fixed: when you open a shared dashboard you subscribed to, changes the owner made to the segment or time range of a
  widget now show right away, not only after reloading the page. Needs Feinwerk Dashboard Sharing 1.0.3 or later.
- Fixed: removing a dashboard now also removes its segments and time ranges. Before, a dashboard you created later
  could take them over.
- Fixed: going from a dashboard with a default segment to a goal page could keep the dashboard's segment.
- Fixed: opening a dashboard with a dashboard default segment could leave the dashboard empty. The default segment is now
  applied once the dashboard has loaded.
- Fixed: when a segment or time range cannot be saved, only the plugin's own notification appears (no second, generic
  error box and no error in the browser console).
- If a change was saved but the dashboard could not be updated, a notification asks you to reload the page.
- The segment and time range buttons in a widget header are spaced and coloured like Matomo's own widget buttons.
- From Matomo 5.14.1 on, the "Dashboard default segment" control sits in Matomo's own place above the widgets.

## 0.7.0

- Dashboard sharing has moved to the separate free plugin Feinwerk Dashboard Sharing. Install it to keep
  sharing. No change to the segmentation features or your data.

## 0.6.0

- A dashboard-wide default segment now filters the WHOLE dashboard, including evolution graphs, KPI
  and sparkline widgets, the Live! widget and the visitor map: opening a dashboard whose default is a
  segment activates that segment (it also shows in the global segment selector) and restores your
  previous segment when you leave. Per-widget overrides still apply to server-rendered report/table
  widgets; a manual change to the global segment on the dashboard wins until you reopen it.

## 0.5.4

- Fixed: the per-widget segment/time-range buttons disappeared on Matomo 5.14, which moved the
  dashboard widget header to a new Vue component. The buttons are now placed in the new header
  (with a fallback to the old header on Matomo 5.13 and earlier).
- The segment picker is now searchable (type to filter the segments) and has a "New segment" entry
  that opens Matomo's segment editor, for both the per-widget picker and the dashboard default.
- Dark mode: all plugin controls (segment and time-range pickers, the menus, the share dialog,
  chips and the "synced" banner) now follow Matomo's theme and are legible in dark mode.
- Fixed: a dashboard you had shared is no longer offered or synced after you delete it (its share is
  removed automatically), so a later dashboard reusing that id can't inherit the old share.
- Fixed: subscribing to the same shared dashboard twice (e.g. a double-click) no longer creates a
  duplicate copy.
- Per-site widget overrides are now removed when a website is deleted.
- Failed actions (saving a segment/time range, sharing, subscribing) now show a clear notification
  instead of failing silently.

## 0.5.3

- German translation: in a German Matomo all controls of the plugin (segment and time range pickers,
  dashboard default, sharing) are now shown in German.

## 0.5.2

- Fixed: on dashboards shown to anonymous visitors (public dashboards), an error box appeared because the
  plugin tried to load settings that require a login. The plugin now stays inactive for anonymous visitors.
- Prepared for the Matomo Marketplace: English description, FAQ and screenshots.

## 0.5.1

- Fixed: installing the plugin could fail with an SQL error on Matomo databases without a table prefix.

## 0.5.0

- The plugin is now published by Feinwerk.io and has been renamed from `DashboardSegment` to
  `FeinwerkDashboardSegment`.
- Upgrading: install and activate `FeinwerkDashboardSegment`. It takes over all widget segments,
  periods and shared dashboards and removes the old plugin automatically.
