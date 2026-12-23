__Does it change my existing dashboards?__

No. Until you choose a segment or time range for a widget or set a default segment for the dashboard, everything behaves exactly like standard Matomo.

__Which segments can I use?__

Every saved Matomo segment you are allowed to see for the website. Open the segment menu in the widget header; a search field filters long lists. To create a new segment, choose "New segment" in the menu: it opens Matomo's segment editor, and the saved segment is then available in the menu.

__There are no segments on my website yet. How do I start?__

The menus then offer ready-made ones: mobile visitors, returning visitors, visitors from search engines and, where your Matomo version tells them apart, visitors from AI assistants. One click creates the segment in Matomo, for this website and as your own, and the widget shows it at once. If your Matomo computes reports by cron job only, the numbers appear after its next run. The offer shows to users who may create segments and disappears once the website has a segment of another kind.

__Which time ranges can a widget have?__

Today, yesterday, the last 7, 30 or 90 days, this week, last week, this month, last month, this year and last year. The widget keeps its time range when you change the date of the dashboard. "×" in the bar under the widget title brings it back to the dashboard's date. A time range set through the API, for example a certain month, shows in the bar with its dates.

__Which widgets support a segment or time range of their own?__

Report widgets that show a table, for example Channel Types, Pages, Entry pages, Countries, Device type or Campaigns. Graphs and charts, sparklines, the overview widgets (Visits Overview, Goals and Ecommerce overview), the Real-time widgets, the Visitor Map and widgets of other plugins that load their data in the browser (such as those of Feinwerk Live Dashboard) show no segment or time range buttons and follow the segment of the whole dashboard.

__How do I filter graphs and the Real-time widget then?__

With the "Default segment" button in the bar at the top, next to the date. It filters the whole dashboard, including graphs, sparklines, the Real-time widgets and the Visitor Map. When you leave the dashboard, the segment you had before comes back, unless you picked another one at the top meanwhile.

__Can I bookmark a dashboard with a certain segment?__

Yes. Pick the segment at the top and bookmark the page, or copy its address. The address opens your dashboard with that segment, even if the dashboard has another default segment. The menu of the "Default segment" button leads back to the default, and opened from the menu the dashboard starts with its default segment as always. In Matomo every user has dashboards of their own: a colleague who opens the address sees their own dashboard with that segment. To give a dashboard to colleagues, use Feinwerk Dashboard Sharing.

__What happens when a saved segment is changed or deleted in Matomo?__

Widgets and default segments that use it take over a change of its conditions. If you can also choose another saved segment with the same conditions, your widgets and defaults keep them. A widget whose segment was deleted keeps the conditions it had and shows "(deleted)" after the name; choose another segment in its menu.

__Can the same widget appear twice with different segments or time ranges?__

Yes. In the segment menu of a widget, the copy symbol next to a segment adds a copy of the widget with that segment right below it, for example to compare all visits with mobile visitors. The time range menu has the same symbol, for example to see last month below this month. On a phone or tablet, use "Add a copy with another segment" or "Add a copy with another time range" below the list.

__Can I compare two segments in one table?__

Yes. Open the segment menu of the widget and choose "Compare with a segment". The table then shows both segments row by row, for example mobile visitors and all visits, while the rest of the dashboard stays as it is. "×" on the chip under the widget title ends the comparison. For more than two segments use Matomo's own comparison at the top, which applies to the whole page.

__Are my choices the same on every website?__

No. Segments and time ranges are stored per user, dashboard and website, so each website keeps its own setup. Where a dashboard has no settings for a website yet, the menu of the "Default segment" button offers to copy those of another website. Segments that do not exist there are left out and named, a comparison stays behind together with the widget's own segment, and everything else is copied. Nothing you have set is ever replaced. To use a segment on several websites, make it available for all websites in Matomo's segment editor (the ready-made segments are created for one website).

__What do anonymous visitors of a public dashboard see?__

The dashboard with its normal segment. Segment choices belong to signed-in users, so the plugin stays inactive for anonymous visitors.

__Does it work with Feinwerk Dashboard Sharing?__

Yes. When you share a dashboard, the copies of your colleagues take the segments and time ranges of your widgets along. Matomo's own "Copy dashboard to user" takes them along as well.

__Where do I find more Feinwerk plugins?__

Install Feinwerk Connector from the Matomo Marketplace. It lists all Plugins for Matomo by Feinwerk, free and paid, and installs and updates them with one click.

__Where do I get help?__

Documentation: https://plugins.feinwerk.io/en/docs/plugins/FeinwerkDashboardSegment. Support: support@feinwerk.io.
