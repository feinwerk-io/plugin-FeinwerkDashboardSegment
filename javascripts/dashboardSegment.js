/**
 * Matomo - free/libre analytics platform
 *
 * FeinwerkDashboardSegment: applies a segment AND/OR a period override per dashboard widget INSTANCE by
 * wrapping the global widgetsHelper.loadWidgetAjax choke point, and adds pickers to each widget
 * header plus a dashboard-wide default segment control. Pure-additive: no core files are modified.
 *
 * Per-instance: Matomo gives every instance of the same widget the identical `widgetId`, so we tag
 * each instance with a stable `dsSegId` stored in its layout parameters (persisted through
 * Dashboard's own saveLayout) and key overrides by that id, per site.
 *
 * @link    https://matomo.org
 * @license https://www.gnu.org/licenses/gpl-3.0.html GPL v3 or later
 */
(function () {
    'use strict';

    var NONE = '__none__';
    // Request parameter of a widget set to "No segment (all data)", see applyAction()
    var NO_SEGMENT_PARAM = 'fwdsNoSegment';
    // The symbol of the "Default segment" button: a pin, for the segment that stays with this dashboard. Matomo's own segment
    // selector stands right beside it with the segment symbol. Drawn here, Matomo's icon font has none.
    var PIN = '<svg viewBox="2 2 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false">'
        + '<path d="M8 3h8M9.5 3v6.5L6 13.5V15h12v-1.5L14.5 9.5V3M12 15v6"/></svg>';
    // The symbol of a comparison: two halves side by side
    var COMPARE = '<svg viewBox="2 2 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false">'
        + '<path d="M12 3v18M8 6H4v12h4M16 6h4v12h-4"/></svg>';

    // Period presets: key -> Matomo period/date pair + translation key, in the order and blocks of Matomo's own date
    // picker (`block`: a line above the row).
    var PERIOD_PRESETS = [
        { key: 'today',     period: 'day',   date: 'today',     label: 'FeinwerkDashboardSegment_PeriodToday', block: true },
        { key: 'yesterday', period: 'day',   date: 'yesterday', label: 'FeinwerkDashboardSegment_PeriodYesterday' },
        { key: 'last7',     period: 'range', date: 'last7',     label: 'FeinwerkDashboardSegment_PeriodLast7', block: true },
        { key: 'last30',    period: 'range', date: 'last30',    label: 'FeinwerkDashboardSegment_PeriodLast30' },
        { key: 'last90',    period: 'range', date: 'last90',    label: 'FeinwerkDashboardSegment_PeriodLast90' },
        { key: 'lastWeek',  period: 'week',  date: 'lastWeek',  label: 'FeinwerkDashboardSegment_PeriodLastWeek', block: true },
        { key: 'lastMonth', period: 'month', date: 'lastMonth', label: 'FeinwerkDashboardSegment_PeriodLastMonth' },
        { key: 'lastYear',  period: 'year',  date: 'lastYear',  label: 'FeinwerkDashboardSegment_PeriodLastYear' },
        { key: 'week',      period: 'week',  date: 'today',     label: 'FeinwerkDashboardSegment_PeriodWeek', block: true },
        { key: 'month',     period: 'month', date: 'today',     label: 'FeinwerkDashboardSegment_PeriodMonth' },
        { key: 'year',      period: 'year',  date: 'today',     label: 'FeinwerkDashboardSegment_PeriodYear' }
    ];
    // The date a widget request gets. "Last week, month, year" goes out as the first day of that period, from Matomo's
    // calendar in the browser (time zone of the website): Matomo's server counts back from today, so on the 31st "last
    // month" can be the current one ("31 November" is the 1st of December).
    function requestDate(period, date) {
        if (!/^last(Week|Month|Year)$/.test(date)) { return date; }
        try {
            var first = window.CoreHome.Periods.parse(period, date).getDateRange()[0];
            var two = function (n) { return (n < 10 ? '0' : '') + n; };
            return first.getFullYear() + '-' + two(first.getMonth() + 1) + '-' + two(first.getDate());
        } catch (e) {
            return date; // Matomo knows these words too
        }
    }
    function presetByKey(key) {
        var found = null;
        PERIOD_PRESETS.forEach(function (p) { if (p.key === key) { found = p; } });
        return found;
    }
    // A widget's own time range outside the menu (set through the API, for example a fixed month): the menu shows it as
    // the current choice under this key
    var OWN_PERIOD = '__own__';

    // "from ... to ..." for the chip's tooltip (presets count from today). Matomo's own period helpers (site time zone);
    // '' where they are missing or cannot read the time range.
    function rangeText(period, date) {
        try {
            var range = window.CoreHome.Periods.parse(period, date).getDateRange();
            var lang = (window.piwik && window.piwik.language) || undefined;
            var fmt = function (d) { return d.toLocaleDateString(lang, { year: 'numeric', month: 'short', day: 'numeric' }); };
            if (range[0].getTime() === range[1].getTime()) { return fmt(range[0]); }
            return _pk_translate('General_DateRangeFromTo', [fmt(range[0]), fmt(range[1])]);
        } catch (e) {
            return '';
        }
    }

    function presetForStored(period, date) {
        var found = null;
        PERIOD_PRESETS.forEach(function (p) { if (p.period === period && p.date === date) { found = p; } });
        return found;
    }

    var FeinwerkDashboardSegment = {
        // resolved settings for the active dashboard/site:
        //   { widgets: { instanceId: { segment: action, period: {period,date} } }, defaultAction }
        settings: { widgets: {}, defaultAction: null },
        sources: [], // the other websites this dashboard has settings for, only while it has none for this one
        idDashboard: null,
        wrapped: false,
        segments: null,
        baselineSegment: null, // encoded global segment the user had before we first drove it (restore target)
        appliedSegment: null,  // encoded global segment we last set for a dashboard default (null = we drive nothing)
        // tells Feinwerk Dashboard Sharing that a sync of a copy needs no new drawing for this plugin (fwsh:synced with
        // redrawn false is handled), so a copy can be synced on every visit
        syncWithoutRedraw: true
    };

    // Current dashboard id from the URL hash (category `Dashboard_Dashboard`, the id is the `subcategory`). null on
    // every other page: goal pages and other reports use numeric subcategories too.
    function currentDashboardId() {
        var broadcast = window.broadcast;
        if (!broadcast) { return null; }
        var category = broadcast.getValueFromHash('category') || broadcast.getValueFromUrl('category') || '';
        if (category !== 'Dashboard_Dashboard') { return null; }
        var value = broadcast.getValueFromHash('subcategory') || broadcast.getValueFromUrl('subcategory') || '';
        var id = parseInt(value, 10);
        return isNaN(id) ? null : id;
    }

    function currentIdSite() {
        if (window.piwik && window.piwik.idSite) { return window.piwik.idSite; }
        var broadcast = window.broadcast;
        var v = (broadcast && (broadcast.getValueFromHash('idSite') || broadcast.getValueFromUrl('idSite'))) || '';
        return v || null;
    }

    // Idiomatic Matomo request via ajaxHelper (handles CSRF token + idSite/period/date defaults).
    // NOTE: ajaxHelper auto-injects the page's global `segment`/`period`/`date`, so our own payload
    // uses distinct names (segmentValue / periodValue / dateValue) to avoid being clobbered.
    // `ownErrorUi`: the caller shows its own notification on failure, so core's generic error box
    // is switched off for this request (as core does for createErrorNotification: false).
    // Opening a page from the menu makes Matomo abort every request in its globalAjaxQueue. The plugin may have asked
    // for the settings of the dashboard just opened before that happens, and a save must not get lost either, so its
    // requests stay out of the queue. An answer that comes after the user left the dashboard is dropped where it would
    // do harm (settingsRead, dashboardEntry, loadSegments).
    // Rejects also where no answer comes at all (connection lost, request blocked: status 0). ajaxHelper leaves its
    // promise open then, and whatever waits for it would wait forever. A moment later: a page the browser is leaving
    // loses its requests too, and nothing is to follow there.
    function dsAjax(action, getParams, postParams, ownErrorUi) {
        var ajax = new window.ajaxHelper();
        ajax.addParams(window.$.extend({ module: 'FeinwerkDashboardSegment', action: action }, getParams || {}), 'get');
        if (postParams) { ajax.addParams(postParams, 'post'); }
        ajax.withTokenInUrl();
        ajax.setFormat('json');
        if (ownErrorUi) { ajax.setErrorCallback(null); }
        ajax.abortable = false;
        return new Promise(function (resolve, reject) {
            var promise = ajax.send();
            var handle = ajax.requestHandle;
            // older Matomo 5 versions do not know `abortable` and queue every request
            var at = handle && window.globalAjaxQueue ? window.globalAjaxQueue.indexOf(handle) : -1;
            if (at !== -1) { window.globalAjaxQueue.splice(at, 1); }
            if (handle && typeof handle.fail === 'function') {
                handle.fail(function (xhr) {
                    if (lostRequest(xhr)) { window.setTimeout(function () { reject(xhr); }, 300); }
                });
            }
            promise.then(resolve, reject);
        });
    }

    function lostRequest(xhr) { return !!xhr && xhr.status === 0; }

    // User-facing toast for a failed action (previously these failed silently with only a console
    // error). Reuses Matomo's own notification UI; guarded so a missing require() — e.g. in the JS
    // smoke test — never throws.
    // `long`: half a minute to read it, or until the user closes it (Matomo's "transient" notices would stay longer, but go as
    // soon as the segment at the top changes)
    function notify(message, context, long) {
        try {
            var UI = require('piwik/UI');
            new UI.Notification().show(message, window.$.extend({ context: context || 'error', type: 'toast' }, long ? { toastLength: 30000 } : {}));
        } catch (e) {
            if (window.console) { window.console.error('FeinwerkDashboardSegment:', message); }
        }
    }

    // A notice for the page as it loads again: kept for a moment in this tab, shown once
    var KEPT_NOTICE = 'fwdsNotice';
    function keepNotice(message, context) {
        try { window.sessionStorage.setItem(KEPT_NOTICE, JSON.stringify({ message: message, context: context, at: Date.now() })); } catch (e) { /* no notice */ }
    }
    function showKeptNotice() {
        var kept = null;
        try {
            kept = JSON.parse(window.sessionStorage.getItem(KEPT_NOTICE) || 'null');
            window.sessionStorage.removeItem(KEPT_NOTICE);
        } catch (e) { return; }
        if (kept && Date.now() - kept.at < 60000) { notify(kept.message, kept.context); }
    }

    // A text (a segment name) inside a notification, which Matomo shows as HTML
    function htmlText(value) {
        return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
    }

    function notifySaveError() { notify(_pk_translate('FeinwerkDashboardSegment_SaveError'), 'error'); }

    // ---- per-instance identity --------------------------------------------------------------

    function instanceIdOf(widget) {
        return (widget && widget.widgetParameters && widget.widgetParameters.dsSegId) || '';
    }

    function newInstanceId() {
        return 'i' + (new Date()).getTime().toString(36) + Math.random().toString(36).slice(2, 8);
    }

    function ensureInstanceId(widget) {
        var id = instanceIdOf(widget);
        if (!id) {
            id = newInstanceId();
            widget.setParameters({ dsSegId: id });
        }
        widget.element.attr('data-ds-segid', id);
        return id;
    }

    function reloadWidgetEl($el) {
        try {
            $el.dashboardWidget('reload', false, true);
        } catch (e) {
            if (window.console) { window.console.error('FeinwerkDashboardSegment reload failed', e); }
        }
    }

    // A segment as Matomo's ajaxHelper expects it: it puts the segment into the address as it is, so a saved definition has
    // to be encoded first, as in the address of the page. Otherwise a "+" in a value reaches the reports as a space.
    function forRequest(segment) { return isEncoded(segment) ? segment : encodeURIComponent(segment); }

    function isEncoded(segment) { return !/[=<>@^$]/.test(segment); } // none of the operators

    // The other way round: the definition a segment from a request or a table stands for.
    function plainSegment(segment) {
        try { return isEncoded(segment) ? decodeURIComponent(segment) : segment; } catch (e) { return segment; }
    }

    // A widget's own segment setting on an outgoing params object. The dashboard default reaches the widgets through the
    // segment at the top (syncGlobalSegmentForDashboard), like graphs and Live!, so a segment the user picks at the top
    // during the visit wins for every widget (README); only a widget's own setting changes its request.
    function applyAction(params, action) {
        delete params[NO_SEGMENT_PARAM];
        if (!action) { return; }
        if (action.action === 'remove') {
            // Matomo's ajaxHelper fills a missing or empty segment with the page's one. An explicit empty segment is
            // kept since Matomo 5.14; the marker makes installNoSegmentDefault() keep it on every version. Matomo copies
            // the widget request's parameters into the widget's tables, so their own requests (sorting, paging) carry
            // the marker too, while they leave the empty segment out.
            params.segment = '';
            params[NO_SEGMENT_PARAM] = '1';
        } else if (action.action === 'set') { params.segment = forRequest(action.segment); }
        // 'inherit' (or absent) => leave params.segment untouched.
    }

    // The segment a widget shows, by the one in its request or its settings: that one, else the one at the top
    function shownWith(segment) { return plainSegment(segment || '') || pageSegment(); }

    // A widget's own comparison on an outgoing params object, after its segment: Matomo compares the request's segment with
    // the ones listed ('' = all visits), row by row, and its tables keep the list for sorting, search and subtables. It takes
    // the place of a comparison chosen at the top. The segment the widget shows anyway is no comparison.
    function applyComparison(params, compare) {
        if (!compare) { return; }
        var shown = hasNoSegmentMarker(params) ? '' : shownWith(params.segment);
        delete params.compareSegments;
        // encoded as well: Matomo decodes it once more on its way to the reports
        if (!sameSegment(compare.segment, shown)) { params.compareSegments = [forRequest(compare.segment)]; }
    }

    // A request that carries the marker gets no segment from the page: only that default is switched off, a segment the
    // request names itself (a table row's segmented visitor log, for example) stays. Installed once, and only when
    // Matomo's ajaxHelper has the method; an error inside leaves Matomo's own behaviour.
    var noSegmentDefaultFor = null;
    function hasNoSegmentMarker(params) {
        return !!params && String(params[NO_SEGMENT_PARAM]) === '1';
    }
    function installNoSegmentDefault() {
        var proto = window.ajaxHelper && window.ajaxHelper.prototype;
        if (!proto || typeof proto.mixinDefaultGetParams !== 'function' || noSegmentDefaultFor === proto) { return; }
        var original = proto.mixinDefaultGetParams;
        proto.mixinDefaultGetParams = function (params) {
            try {
                if ((hasNoSegmentMarker(params) || hasNoSegmentMarker(this.postParams))
                    && typeof this.removeDefaultParameter === 'function') {
                    this.removeDefaultParameter('segment');
                }
                if (windowSettings) { applyWindowSettings(this, params); }
                nameAllVisitsInSubtable(params);
            } catch (e) {
                if (window.console) { window.console.error('FeinwerkDashboardSegment no-segment request failed', e); }
            }
            return original.apply(this, arguments);
        };
        noSegmentDefaultFor = proto;
    }

    // The rows below a row, compared: Matomo picks the subtable of each compared segment by its place in the comparison, but
    // takes an empty segment ("All visits") for the first one, and shows the figures of another row there. A blank stands for
    // the same (Matomo trims segments) and is found at its own place.
    function nameAllVisitsInSubtable(params) {
        if (currentDashboardId() === null || !params || !params.idSubtable || !Array.isArray(params.compareSegments)) { return; }
        params.compareSegments = params.compareSegments.map(function (segment) { return segment === '' ? ' ' : segment; });
    }

    // What Matomo gives a compared row (its segment, its filter) comes from the request of the table: "All visits" is a blank
    // there, below a row, and in a widget with settings of its own the segment is encoded once more (see
    // applyComparison()); the windows of such a widget go on with the definition. In every other table Matomo sends the
    // segment on as it is, so it stays.
    function tidyRow(row, table) {
        var $row = row && currentDashboardId() !== null ? window.$(row) : null;
        var override = $row && $row.data('param-override');
        var given = override && override.segment;
        if (typeof given !== 'string' || given === '') { return; }
        var tidy = window.$.extend({}, override);
        if (given.trim() === '') {
            delete tidy.segment;
            var filter = String($row.attr('data-segment-filter') || '');
            if (/^\s+;/.test(filter)) { $row.attr('data-segment-filter', filter.replace(/^\s+;/, '')); }
        } else if (ownSettingsOf(table)) { tidy.segment = plainSegment(given); }
        $row.data('param-override', tidy);
    }

    // ---- the windows behind a table row ------------------------------------------------------
    // Matomo opens row evolution, transitions and page performance with the segment and the date of the page. In a widget
    // with settings of its own they would show other numbers than its table, so a click on a row hands the settings over
    // where Matomo keeps those of the window: in the address (Matomo's own way for the rows of a comparison), so they also
    // hold after a reload of the page. Segmented visitor log takes them from the table itself; page overlay is a page of its
    // own that always shows the current month.
    var rowActionsOf = null;   // Matomo's list of row actions the extension is installed for
    var clickedAction = null;  // the row action whose click runs right now
    var clickedRow = null;     // the row it was on
    var windowSettings = null; // the settings for the request that runs right now (page performance)
    var WINDOW_MARK = ':fwds:';

    // { segment ('' = none), period, date } of the widget a table is in, only what the widget sets itself; null without
    // settings of its own
    function ownSettingsOf(table) {
        if (currentDashboardId() === null || !table || !table.$element) { return null; }
        var $widget = table.$element.closest('[widgetId]');
        var widget = $widget.length ? widgetObjectOf($widget[0]) : null;
        var entry = widget && FeinwerkDashboardSegment.entryFor(instanceIdOf(widget));
        var own = {};
        if (entry && entry.segment && entry.segment.action === 'set') { own.segment = entry.segment.segment; }
        if (entry && entry.segment && entry.segment.action === 'remove') { own.segment = ''; }
        if (entry && entry.period && entry.period.period) {
            own.period = entry.period.period;
            own.date = requestDate(entry.period.period, entry.period.date);
        }
        return Object.keys(own).length || (entry && entry.compare) ? own : null;
    }

    // The settings for a window of one row: a row of a comparison shows its own segment, which Matomo does not name for
    // the row "All visits"
    function settingsOfRow(own, table, row) {
        var compared = (table.param && table.param.compareSegments) || [];
        if (!compared.length || !row || !window.$(row).hasClass('comparisonRow')) { return own; }
        return window.$.extend({}, own, { segment: plainSegment((window.$(row).data('param-override') || {}).segment || '') });
    }

    function applyWindowSettings(request, params) {
        ['segment', 'period', 'date'].forEach(function (name) {
            if (typeof windowSettings[name] === 'string') { params[name] = windowSettings[name]; }
        });
        if (windowSettings.segment) { params.segment = forRequest(windowSettings.segment); }
        if (windowSettings.segment === '') { // see applyAction()
            params[NO_SEGMENT_PARAM] = '1';
            if (typeof request.removeDefaultParameter === 'function') { request.removeDefaultParameter('segment'); }
        }
    }

    // How each window takes its settings: `open` gets the arguments of openPopover(), the settings of the clicked row, the
    // action and the settings of the widget, and gives the arguments to go on with; `show` wraps the opening of a window
    // from the address.
    var ROW_WINDOWS = {
        // (method, parameters, label): what the row names itself stays
        RowEvolution: {
            open: function (args, own, action, ofWidget) {
                var row = args[1] || {};
                // several rows of a comparison: Matomo finds them by their place in the whole comparison, the one of this
                // table (it looks at the one at the top of the page)
                var several = row.labelSeries !== undefined;
                var params = window.$.extend({}, several ? ofWidget : own, row);
                if (params.segment) { params.segment = forRequest(params.segment); }
                var compared = action.dataTable && action.dataTable.param && action.dataTable.param.compareSegments;
                if (several && compared) { params.compareSegments = compared; }
                // the periods compared at the top are not those of a widget with its own time range
                if (own.period) { delete params.comparePeriods; delete params.compareDates; }
                if (params.segment === '') { params[NO_SEGMENT_PARAM] = '1'; }
                return [args[0], params].concat(args.slice(2));
            }
        },
        // ("name:value:...:type:page"); on Matomo 5 a click on another page in the window opens it with the page alone
        Transitions: {
            open: function (args, own) {
                return [Object.keys(own).map(function (name) { return name + ':' + encodeURIComponent(own[name]) + ':'; }).join('') + args[0]];
            },
            follow: function (args, action) {
                return action.fwdsSettings && !TRANSITION_SETTINGS.test(args[0]) ? [action.fwdsSettings + args[0]] : args;
            },
            show: function (args, action, go) {
                action.fwdsSettings = (TRANSITION_SETTINGS.exec(args[0]) || [''])[0];
                return go(args);
            }
        },
        // (method, label[, flat]), joined by Matomo, which reads no further part
        PagePerformance: {
            open: function (args, own) {
                if (!Object.keys(own).length) { return args; }
                return args.slice(0, -1).concat([args[args.length - 1] + WINDOW_MARK + encodeURIComponent(JSON.stringify(own))]);
            },
            show: function (args, action, go) {
                var parts = String(args[0]).split(WINDOW_MARK);
                if (parts.length < 2) { return go(args); }
                try { windowSettings = JSON.parse(decodeURIComponent(parts[1])); } catch (e) { windowSettings = null; } // a cut-off link
                try { return go([parts[0]]); } finally { windowSettings = null; }
            }
        }
    };
    // Segmented visitor log takes the settings from the table itself. For a row of a comparison Matomo 5 adds the segment of
    // the table to the filter of the row, or sends the segment of the row without its filter. The visitors are those of the
    // compared segment who belong to the row above, which holds the complete filter. Matomo 6 does it right.
    ROW_WINDOWS.SegmentVisitorLog = {
        // (method, segment, parameters)
        open: function (args, own, action) {
            var $row = clickedRow ? window.$(clickedRow) : null;
            var params = window.$.extend({}, args[2]);
            if (!$row || !$row.hasClass('comparisonRow') || params.intersectSegment !== undefined) { return args; }
            var ofTable = plainSegment(String((action.dataTable.param || {}).segment || ''));
            if (params.segment === undefined && !(ofTable && String(args[1]).indexOf(ofTable + ';') === 0)) { return args; }
            var filter = $row.prevAll('tr.parentComparisonRow').first().attr('data-segment-filter') || $row.attr('data-segment-filter');
            if (!filter) { return args; }
            var parts = [params.segment, filter, (action.dataTable.props || {}).segmented_visitor_log_segment_suffix];
            delete params.segment;
            return [args[0], parts.filter(function (part, i) { return part && parts.indexOf(part) === i; }).join(';'), params].concat(args.slice(3));
        }
    };
    var TRANSITION_SETTINGS = /^(?:(?:segment|period|date|idSite):[^:]*:)+/;

    function extendRowAction(proto, how) {
        var trigger = proto.trigger;
        var openPopover = proto.openPopover;
        var doOpenPopover = proto.doOpenPopover;
        proto.trigger = function () {
            var before = clickedAction;
            // a table inside a table hands the click on to the row above it: the row clicked is the first one
            if (!before) {
                clickedRow = arguments[3] || arguments[0];
                try { tidyRow(clickedRow, this.dataTable); } catch (e) { /* the row stays as Matomo made it */ }
            }
            clickedAction = this;
            try { return trigger.apply(this, arguments); } finally { clickedAction = before; if (!before) { clickedRow = null; } }
        };
        proto.openPopover = function () {
            var args = Array.prototype.slice.call(arguments);
            try {
                var own = clickedAction === this ? ownSettingsOf(this.dataTable) : null;
                if (own) { args = how.open(args, settingsOfRow(own, this.dataTable, clickedRow), this, own); } else if (how.follow && clickedAction !== this) { args = how.follow(args, this); }
            } catch (e) {
                args = arguments; // the window opens as Matomo does it
                if (window.console) { window.console.error('FeinwerkDashboardSegment row action', e); }
            }
            return openPopover.apply(this, args);
        };
        if (!how.show) { return; }
        proto.doOpenPopover = function () {
            var self = this;
            return how.show(Array.prototype.slice.call(arguments), this, function (args) { return doOpenPopover.apply(self, args); });
        };
    }

    function installRowActions() {
        var registry = window.DataTable_RowActions_Registry;
        if (!registry || typeof registry.getActionByName !== 'function' || rowActionsOf === registry) { return; }
        rowActionsOf = registry;
        Object.keys(ROW_WINDOWS).forEach(function (name) {
            try {
                var action = registry.getActionByName(name);
                var instance = action && action.createInstance(null);
                if (instance) { extendRowAction(Object.getPrototypeOf(instance), ROW_WINDOWS[name]); }
            } catch (e) {
                if (window.console) { window.console.error('FeinwerkDashboardSegment row action ' + name, e); }
            }
        });
        // later Matomo versions read only listed parameters from the address
        var allowed = window.DataTable_RowActions_RowEvolution && window.DataTable_RowActions_RowEvolution.allowedExtraParamKeys;
        if (allowed && typeof allowed.push === 'function' && allowed.indexOf(NO_SEGMENT_PARAM) === -1) { allowed.push(NO_SEGMENT_PARAM); }
        try { extendTransitions(); } catch (e) {
            if (window.console) { window.console.error('FeinwerkDashboardSegment transitions', e); }
        }
    }

    function extendTransitions() {
        // Matomo puts the segment of the window into the address of the request as it is and fills an empty one with the
        // page's: the marker keeps it empty
        var model = window.Piwik_Transitions_Model && window.Piwik_Transitions_Model.prototype;
        if (model && typeof model.loadData === 'function') {
            var loadData = model.loadData;
            model.loadData = function (actionType, actionName, settings) {
                var args = Array.prototype.slice.call(arguments);
                this.fwdsOwnSettings = currentDashboardId() !== null && !!settings
                    && ['segment', 'period', 'date'].some(function (name) { return typeof settings[name] === 'string'; });
                if (settings && typeof settings.segment === 'string') {
                    args[2] = window.$.extend({}, settings, { segment: forRequest(settings.segment) });
                    if (settings.segment === '') { args[2][NO_SEGMENT_PARAM] = '1'; }
                }
                return loadData.apply(this, args);
            };
            // The share of all page views: Matomo reads their number once, for the segment and the date of the page. A
            // window with other settings shows no share, as Matomo does without that number.
            var total = model.getTotalNbPageviews;
            if (typeof total === 'function') {
                model.getTotalNbPageviews = function () { return this.fwdsOwnSettings ? false : total.apply(this, arguments); };
            }
            var whenTotal = model.whenTotalNbPageviewsLoaded;
            if (typeof whenTotal === 'function') {
                model.whenTotalNbPageviewsLoaded = function (callback) {
                    if (this.fwdsOwnSettings) { callback(false); return undefined; }
                    return whenTotal.apply(this, arguments);
                };
            }
        }
        // A page below a custom dimension: Matomo opens it with the condition of its row alone, the time range is added
        var transitions = window.DataTable_RowActions_Transitions;
        if (!transitions || typeof transitions.launchForUrl !== 'function') { return; }
        var launch = transitions.launchForUrl;
        transitions.launchForUrl = function (url, segment) {
            var own = null;
            try { own = clickedAction ? ownSettingsOf(clickedAction.dataTable) : null; } catch (e) { /* as Matomo opens it */ }
            if (!own || !own.period) { return launch.apply(this, arguments); }
            var range = ':period:' + encodeURIComponent(own.period) + ':date:' + encodeURIComponent(own.date);
            return segment ? launch.call(this, url, segment + range) : launch.call(this, url + range);
        };
    }

    // ---- settings access --------------------------------------------------------------------

    FeinwerkDashboardSegment.entryFor = function (instanceId) {
        return (instanceId && Object.prototype.hasOwnProperty.call(this.settings.widgets, instanceId))
            ? this.settings.widgets[instanceId] : null;
    };

    // Effective period override for an instance: {period,date} or null (inherit dashboard range).
    FeinwerkDashboardSegment.periodFor = function (instanceId) {
        var e = this.entryFor(instanceId);
        return (e && e.period) || null;
    };

    // Stored raw segment value for the picker ('' = inherit, NONE, or a definition).
    FeinwerkDashboardSegment.currentWidgetValue = function (instanceId) {
        var e = this.entryFor(instanceId);
        var a = e && e.segment;
        if (!a) { return ''; }
        if (a.action === 'remove') { return NONE; }
        if (a.action === 'set') { return a.segment; }
        return '';
    };

    // The segment a widget is compared with, as its menu names it: '' = no comparison, NONE = all visits, or a definition
    FeinwerkDashboardSegment.currentComparison = function (instanceId) {
        var e = this.entryFor(instanceId);
        return e && e.compare ? (e.compare.segment || NONE) : '';
    };

    // The segment a widget shows right now: its own one, else the one at the top ('' = all visits)
    FeinwerkDashboardSegment.shownSegment = function (instanceId) {
        var own = this.currentWidgetValue(instanceId);
        return own === NONE ? '' : (own || pageSegment());
    };

    FeinwerkDashboardSegment.currentDefaultValue = function () {
        var a = this.settings.defaultAction;
        if (!a) { return ''; }
        if (a.action === 'remove') { return NONE; }
        if (a.action === 'set') { return a.segment; }
        return '';
    };

    // The choice the time range menu marks: a preset key, OWN_PERIOD for a time range outside the menu, '' = inherit.
    FeinwerkDashboardSegment.currentPeriodKey = function (instanceId) {
        var p = this.periodFor(instanceId);
        if (!p || !p.period) { return ''; }
        var preset = presetForStored(p.period, p.date);
        return preset ? preset.key : OWN_PERIOD;
    };

    // What a widget's chip shows for its own time range: { label, dates } with the menu's text for a preset, Matomo's own
    // text for another time range ("November 2026"), the stored values where Matomo cannot read them; null without one.
    FeinwerkDashboardSegment.periodShown = function (instanceId) {
        var p = this.periodFor(instanceId);
        if (!p || !p.period) { return null; }
        var preset = presetForStored(p.period, p.date);
        if (preset) { return { label: _pk_translate(preset.label), dates: rangeText(p.period, p.date) }; }
        var label = '';
        try { label = String(window.CoreHome.Periods.parse(p.period, p.date).getPrettyString() || ''); } catch (e) { label = ''; }
        return label ? { label: label, dates: rangeText(p.period, p.date) } : { label: p.period + ' ' + p.date, dates: '' };
    };

    // The rows of a widget's time range menu: "Use dashboard time range", the widget's own time range where it is not a
    // preset (marked as the current choice), then the presets.
    FeinwerkDashboardSegment.periodItems = function (current, instanceId) {
        var items = [{ label: _pk_translate('FeinwerkDashboardSegment_InheritPeriod'), value: '' }];
        var shown = current === OWN_PERIOD ? this.periodShown(instanceId) : null;
        if (shown) { items.push({ label: shown.label, value: OWN_PERIOD, title: shown.dates ? shown.label + '\n' + shown.dates : '', noAction: true }); }
        PERIOD_PRESETS.forEach(function (p) { items.push({ label: _pk_translate(p.label), value: p.key, block: !!p.block }); });
        return items;
    };

    // The rows of the menu "Time range for the copy": "Use dashboard time range" only where the original has its own
    FeinwerkDashboardSegment.periodCopyItems = function (instanceId) {
        var items = this.periodItems('', instanceId);
        return this.periodFor(instanceId) ? items : items.slice(1);
    };

    // ---- core wrapper -----------------------------------------------------------------------

    // ---- widget loads wait for the dashboard's settings -------------------------------------
    // Where the plugin's settings answer comes after Matomo started the widgets (a slow server), every widget would
    // load once without the dashboard's default and once more with it. Until the settings of the dashboard just entered
    // are known, its widget loads wait here; then they go out with their overrides, or are dropped when the default
    // changes the segment at the top (Matomo reloads every widget for that). If the settings do not come in time, they
    // go out as they are; a later answer is applied then.
    // No widget may stay empty because of this: a load waits MAX_WAIT at most, and one left to Matomo's reload goes out
    // itself when that reload does not come (leaveToReload). Matomo takes the old widgets off the page as soon as it
    // starts to reload, so that shows within RELOAD_WAIT.
    var MAX_WAIT = 5000;
    var RELOAD_WAIT = 2500;
    var settingsKnownFor = null;
    var heldLoads = [];
    var holdTimer = null;
    var leftLoads = [];      // loads Matomo's reload of the dashboard replaces
    var leftTimer = null;

    function settingsContext() {
        return currentIdSite() + '|' + currentDashboardId();
    }

    function settingsKnown() {
        return currentDashboardId() === null || settingsKnownFor === settingsContext();
    }

    function markSettingsKnown() {
        settingsKnownFor = settingsContext();
    }

    // Another dashboard (or site) is entered: what waited for the one left never goes out, and its timer stops.
    function forgetSettingsKnown() {
        settingsKnownFor = null;
        takeHeldLoads().concat(takeLeftLoads()).forEach(function (held) { held.aborted = true; held.handle.aborted = true; });
    }

    function takeHeldLoads() {
        var list = heldLoads;
        heldLoads = [];
        if (holdTimer !== null) { window.clearTimeout(holdTimer); holdTimer = null; }
        return list;
    }

    function sendHeldLoads(list) {
        list.forEach(function (held) {
            if (held.aborted || widgetGone(held)) { return; }
            try {
                held.real = window.widgetsHelper.loadWidgetAjax.apply(held.self, held.args);
                held.handle.ajaxRequest = (held.real && held.real.ajaxRequest) || held.real || null;
            } catch (e) {
                if (window.console) { window.console.error('FeinwerkDashboardSegment widget load failed', e); }
            }
        });
    }

    // The elements of this widget on the page. More than one where a dashboard holds it twice, none for a preview.
    function widgetElements(widgetUniqueId) {
        if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') { return []; }
        return Array.prototype.filter.call(document.querySelectorAll('[widgetId]'), function (el) {
            return el.getAttribute('widgetId') === String(widgetUniqueId);
        });
    }

    // Matomo rendered the dashboard again while the load waited: the new widget has a load of its own. Only where the
    // element is known to have left the page; in doubt the load goes out, so that no widget stays empty.
    function widgetGone(held) {
        return held.elements.length > 0 && !held.elements.some(function (el) { return document.documentElement.contains(el); });
    }

    function takeLeftLoads() {
        var list = leftLoads;
        leftLoads = [];
        if (leftTimer !== null) { window.clearTimeout(leftTimer); leftTimer = null; }
        return list;
    }

    // Matomo is about to reload the whole dashboard, so these loads need not go out. Should their widgets still be there
    // after RELOAD_WAIT, the reload did not come, and they go out after all.
    function leaveToReload(list) {
        leftLoads = leftLoads.concat(list);
        if (leftTimer !== null || !leftLoads.length) { return; }
        leftTimer = window.setTimeout(function () {
            leftTimer = null;
            var top = widgetSegmentFromAddress();
            var list = takeLeftLoads();
            list.forEach(function (left) {
                // the segment at the top has changed since: take it over as Matomo's own reload of a widget does
                var params = window.$.extend({}, left.args[1]);
                if (top) { params.segment = top; } else if (params.segment === left.top) { delete params.segment; }
                left.args[1] = params;
            });
            sendHeldLoads(list);
        }, RELOAD_WAIT);
    }

    // The handle stands in for Matomo's request object (Matomo 6 returns {aborted, ajaxRequest, abort}).
    function waitingLoad(self, args) {
        var held = { self: self, args: args, elements: widgetElements(args[0]), top: widgetSegmentFromAddress(), real: null, aborted: false };
        held.handle = {
            aborted: false,
            ajaxRequest: null,
            abort: function () {
                held.aborted = true;
                this.aborted = true;
                if (held.real && typeof held.real.abort === 'function') { held.real.abort(); }
            }
        };
        return held;
    }

    function holdLoad(self, args) {
        var held = waitingLoad(self, args);
        heldLoads.push(held);
        if (holdTimer === null) { holdTimer = window.setTimeout(giveUpWaiting, MAX_WAIT); }
        return held.handle;
    }

    // The settings do not come (in time): the widgets load as they are.
    function giveUpWaiting() {
        if (settingsKnown()) { return; }
        markSettingsKnown();
        sendHeldLoads(takeHeldLoads());
    }

    // The handle of a load that does not go out now, null when it may.
    function waitsFor(self, args) {
        if (noticeContext) { noticeContext(); } // the address changed without the plugin having heard of it
        // The dashboard has its layout and loads its widgets: a global segment change waiting for it runs now.
        // Dashboard.Dashboard.mounted normally started it already; this covers a mounted event we did not see.
        markDashboardRendered();
        if (!settingsKnown()) { return holdLoad(self, args); }
        if (globalSegmentChangeAhead()) {
            // That change reloads the whole dashboard right away and Matomo aborts this request then, but the
            // server would still compute it. Not sending it halves the widget requests on entering the dashboard.
            var left = waitingLoad(self, args);
            leaveToReload([left]);
            return left.handle;
        }
        return null;
    }

    FeinwerkDashboardSegment.installWrapper = function () {
        installNoSegmentDefault();
        installRowActions();
        if (this.wrapped || !window.widgetsHelper || typeof window.widgetsHelper.loadWidgetAjax !== 'function') {
            return;
        }
        var original = window.widgetsHelper.loadWidgetAjax;
        var self = this;
        window.widgetsHelper.loadWidgetAjax = function (widgetUniqueId, widgetParameters, onLoaded, onError) {
            try {
                var waiting = waitsFor(this, [widgetUniqueId, widgetParameters, onLoaded, onError]);
                if (waiting) { return waiting; }
            } catch (e) {
                // whatever fails here, the widget loads
                if (window.console) { window.console.error('FeinwerkDashboardSegment widget load', e); }
            }
            var params = widgetParameters;
            try {
                var instanceId = widgetParameters && widgetParameters.dsSegId;
                // Clone so we never mutate the widget's persistent parameter object,
                // and drop our internal marker so it is not sent to the widget request.
                params = window.$.extend({}, widgetParameters);
                delete params.dsSegId;
                var entry = self.entryFor(instanceId);
                applyAction(params, entry && entry.segment);
                applyComparison(params, entry && entry.compare);
                var p = self.periodFor(instanceId);
                if (p && p.period) {
                    params.period = p.period;
                    params.date = requestDate(p.period, p.date);
                    // a comparison of periods at the top belongs to the time range of the page: with a range of its own the
                    // widget would show, for example, 30 days against one day
                    delete params.comparePeriods;
                    delete params.compareDates;
                }
            } catch (e) {
                params = widgetParameters; // fall back to the original on any error
                if (window.console) { window.console.error('FeinwerkDashboardSegment override failed', e); }
            }
            var callbacks = newestOnly(instanceId, onLoaded, onError);
            return original.call(this, widgetUniqueId, params, callbacks[0], callbacks[1]);
        };
        this.wrapped = true;
    };

    // ---- dashboard default -> Matomo global segment -----------------------------------------
    // Reactive Vue widgets (graphs, KPI/single-metric, sparklines, Live!, the map) read the GLOBAL
    // segment and never flow through our loadWidgetAjax wrapper. To make a dashboard default filter
    // them too, we set Matomo's global segment to the default while that dashboard is open and
    // restore the user's baseline when a dashboard has no default. We use the same hash-only idiom
    // as Matomo's own segment selector on a reporting page (CoreHome.MatomoUrl.updateHash): it
    // reloads the widgets WITHOUT a full page reload, so the in-memory state below survives and the
    // baseline capture stays correct. We act only on dashboard entry (a context change), so a manual
    // segment change during a visit stands until re-open. Segment values here are raw definitions
    // (decoded), as MatomoUrl stores/returns them.

    function matomoUrl() {
        return (window.CoreHome && window.CoreHome.MatomoUrl) || null;
    }

    // Guard literal '%' exactly as Matomo's own selector does before MatomoUrl re-encodes the hash
    // (idempotent, so comparing against a value read back from the hash stays consistent).
    function guardSegment(raw) {
        return String(raw).replace(/%$/, '%25').replace(/%([^\d].)/g, '%25$1');
    }

    // The parameters in the address' hash right now. MatomoUrl.hashParsed follows only with the hashchange event: read
    // before that, it names the page just left, and writing it back would send the user there again.
    function hashParams() {
        var mu = matomoUrl();
        return (window.location && parsedHash(window.location.hash)) || (mu && mu.hashParsed && mu.hashParsed.value) || {};
    }

    // The parameters in a hash as it stands in an address or a link, null where Matomo cannot read it.
    function parsedHash(hash) {
        var mu = matomoUrl();
        if (!mu || typeof mu.parse !== 'function' || typeof hash !== 'string') { return null; }
        return mu.parse(hash.replace(/^[#/?]+/, '')) || {};
    }

    // The global segment currently in the URL hash, as a raw (decoded) definition. '' when none.
    function readGlobalSegment() { return hashParams().segment || ''; }

    function querySegment() {
        var mu = matomoUrl();
        return (mu && mu.urlParsed && mu.urlParsed.value && mu.urlParsed.value.segment) || '';
    }

    // The segment Matomo's pages go by: the one in the hash, else the one in the query string. Matomo may move it from
    // there into the hash, which is no pick of the user.
    function pageSegment() { return readGlobalSegment() || querySegment(); }

    // The segments the plugin has put at the top since it took the segment to come back to. The browser's back button
    // brings them back with the addresses of that time: that is no pick of the user.
    var drivenSegments = [];

    function drivenEarlier(segment) {
        return FeinwerkDashboardSegment.appliedSegment !== null && drivenSegments.indexOf(segment) !== -1;
    }

    // Whether the user has picked another segment at the top since the dashboard was entered or the plugin set one, or
    // has opened the dashboard with a segment of its own in the address. It stands then, over a default and over the
    // segment to come back to, and is the user's own from now on.
    function userPickedSegment() {
        var now = pageSegment();
        // the default itself in a link stays the plugin's: leaving the dashboard then works as after a click
        if (drivenEarlier(now) || (now === segmentLeftAtTop && !(linkedEntry && !isDefaultSegment(now)))) { return false; }
        keepSegmentAtTop();
        return true;
    }

    // ---- a segment that comes with the address ----------------------------------------------
    // A link or a bookmark with a segment, or a reload after a pick, opens the dashboard with that segment instead of
    // its default. A click in Matomo's menu only carries on the segment that was at the top before, and so does a page
    // that a script opens: the default applies there. So what counts is the segment from before the address changed.
    var topBefore = '';       // the segment at the top before; '' for a page opened from outside
    var linkedEntry = false;  // the dashboard was entered with a segment of its own in the address

    // Asked when the address has changed, before the plugin forgets which segments it has set itself. A link to a
    // dashboard that the user does not have ends on the first one: Matomo changes the number before anything has
    // rendered, and the link's segment still counts.
    function addressBringsSegment() {
        var now = pageSegment();
        if (linkedEntry && renderedDashboard === null && now === segmentLeftAtTop && !menuJustClicked()) { return true; }
        return now !== '' && now !== topBefore && !drivenEarlier(now);
    }

    function addressParam(name) {
        var b = window.broadcast;
        return (b && (b.getValueFromHash(name) || b.getValueFromUrl(name))) || '';
    }

    // Matomo's own link "View dashboard for this segment" (in its list of segments) asks for the dashboards without
    // saying which one; Matomo then opens the first. Its segment counts even if it was at the top already.
    function forgetTopForSegmentLink(hash) {
        var params = parsedHash(hash) || {};
        if (params.category !== 'Dashboard_Dashboard' || !isNaN(parseInt(params.subcategory, 10))) { return false; }
        topBefore = '';
        return true;
    }

    // Remembers the segment at the top for the next change of the address, per browser tab also for the next page load.
    // An address without a page is only a step: Matomo adds the first page itself.
    var TAB_TOP = 'fwdsTabTop';
    var tabTopWritten = null; // what this page wrote there last

    function pageName() { return currentIdSite() + '|' + currentDashboardId(); }

    function rememberTop() {
        if (forgetTopForSegmentLink(window.location && window.location.hash)
            || !addressParam('category') || !addressParam('subcategory')) { return; }
        topBefore = pageSegment();
        var note = JSON.stringify({ page: pageName(), top: topBefore, own: pickedOnDashboard || linkedEntry });
        if (note === tabTopWritten) { return; }
        try {
            window.sessionStorage.setItem(TAB_TOP, note);
            tabTopWritten = note;
        } catch (e) {
            // in memory only
        }
    }

    function tabTop() {
        try {
            var tab = JSON.parse(window.sessionStorage.getItem(TAB_TOP) || 'null');
            return tab && typeof tab.top === 'string' ? tab : null;
        } catch (e) {
            return null;
        }
    }

    // Whether the page came with an address of its own (a link, a bookmark, a form), not by a reload or the back button.
    function loadedByAddress() {
        var timing = window.performance && window.performance.getEntriesByType && window.performance.getEntriesByType('navigation')[0];
        return !!timing && timing.type === 'navigate';
    }

    // The segment that was at the top before this page loaded, where the load only carries it on; '' for a link, a
    // bookmark or a typed address.
    function topBeforeLoad() {
        var tab = tabTop();
        var byAddress = loadedByAddress();
        if (tab && tab.page === pageName()) {
            // The tab showed this very dashboard (a reload, or a login in between) and knows whether the segment was the
            // user's own. If not, a reload shows the default or, where it overtook that one, the segment from before.
            if (tab.own) { return ''; }
            return byAddress ? tab.top : pageSegment();
        }
        if (!byAddress) { return tab ? tab.top : ''; } // a script has opened another dashboard with a reload
        return openedFromMenu() ? pageSegment() : '';
    }

    // A dashboard opened from Matomo's menu in a new tab (middle button, a click with Ctrl, Cmd or Shift, the browser's
    // own menu) starts with its default as after a plain click. The new tab cannot tell the entry's address from a
    // link, so this tab leaves a note of it for two minutes.
    var MENU_LINKS = 'fwdsMenuLinks';

    function menuLinkKey(hash) {
        var params = parsedHash(hash) || {};
        return [params.idSite, params.subcategory, params.segment].join('|');
    }

    function recentMenuLinks() {
        var list = JSON.parse(window.localStorage.getItem(MENU_LINKS) || '[]');
        var recent = (Array.isArray(list) ? list : []).filter(function (link) {
            return link && typeof link.key === 'string' && Math.abs(Date.now() - link.at) < 2 * 60 * 1000;
        });
        if (!recent.length) { window.localStorage.removeItem(MENU_LINKS); }
        return recent.slice(-20);
    }

    function openedFromMenu() {
        try {
            var here = menuLinkKey(window.location.hash);
            return recentMenuLinks().some(function (link) { return link.key === here; });
        } catch (e) {
            return false;
        }
    }

    // When the menu was last used for this tab. Matomo says nothing about a click in the events that follow it.
    var menuClickedAt = 0;

    function menuJustClicked() { return Date.now() - menuClickedAt < 1000; }

    function noticeMenu(e) {
        var entry = e.target && e.target.closest && e.target.closest('.reportingMenu a, #mobile-left-menu a');
        if (!entry) { return; }
        if (e.type === 'click' && !e.ctrlKey && !e.metaKey && !e.shiftKey) { menuClickedAt = Date.now(); return; }
        if (e.type === 'mousedown' && e.button !== 1) { return; }
        if (!/[?&]category=Dashboard_Dashboard(&|$)/.test(entry.hash || '')) { return; }
        try {
            window.localStorage.setItem(MENU_LINKS, JSON.stringify(recentMenuLinks().concat({ key: menuLinkKey(entry.hash), at: Date.now() })));
        } catch (err) {
            // without localStorage the new tab takes the address for a link
        }
    }

    function keepSegmentAtTop() {
        FeinwerkDashboardSegment.appliedSegment = null;
        FeinwerkDashboardSegment.baselineSegment = null;
        drivenSegments = [];
        rememberDriveState();
        cancelPendingGlobalSegment();
    }

    // The address changed on the same dashboard: remembers whether that was a pick at the top ("All visits" too, which
    // leaves no segment in the address). Until the dashboard is left the default stays one click away in its menu.
    var pickedOnDashboard = false;

    function noticePick() {
        pickedOnDashboard = pageSegment() !== segmentLeftAtTop && !drivenEarlier(pageSegment());
    }

    // A dashboard is left: a segment picked there goes along, and so does one that the new address brings itself.
    // Otherwise the segment from before the dashboard's default comes back (a link without a segment is no pick).
    function keepPickOnLeaving() {
        var now = pageSegment();
        if (pickedOnDashboard || (now !== '' && now !== segmentLeftAtTop && !drivenEarlier(now))) { keepSegmentAtTop(); }
    }

    // Whether this is the segment that the dashboard's settings put at the top (a link may have a percent sign in it
    // unguarded).
    function isDefaultSegment(segment) {
        return guardSegment(segment) === guardSegment(FeinwerkDashboardSegment.desiredGlobalForSettings().value || querySegment());
    }

    // Whether the top shows the dashboard's default segment.
    function defaultIsAtTop() {
        return FeinwerkDashboardSegment.desiredGlobalForSettings().drive && isDefaultSegment(pageSegment());
    }

    // The segment a widget gets from the address, encoded as it stands there (Matomo's dashboardWidget.reload does so).
    function widgetSegmentFromAddress() {
        var b = window.broadcast;
        return (b && (b.getValueFromHash('segment') || b.getValueFromUrl('segment'))) || '';
    }

    // Matomo aborts every pending request when the URL changes. Changing the global segment while a
    // dashboard is still loading (its widget list, its layout) aborts that load and the dashboard
    // stays empty, so on a dashboard the hash is only changed once the dashboard has rendered.
    var segmentLeftAtTop = '';       // the segment at the top on entering the dashboard, or what the plugin set since
    var renderedDashboard = null;    // id of the dashboard Matomo last rendered (null: none / loading)
    var pendingGlobalSegment = null; // {value, from, onApplied} to set once the current dashboard has rendered
    var scheduledGlobalSegment = null; // that change once the dashboard has rendered, until it runs

    function dashboardRendered() {
        var id = currentDashboardId();
        return id === null || id === renderedDashboard;
    }

    // Called when Matomo has mounted the dashboard (Dashboard.Dashboard.mounted, once it has its layout and right before
    // it creates the widgets), when it loads a widget and when a widget has loaded.
    function markDashboardRendered() {
        renderedDashboard = currentDashboardId();
        if (pendingGlobalSegment === null) { return; }
        var pending = pendingGlobalSegment;
        pendingGlobalSegment = null;
        scheduledGlobalSegment = pending;
        // after the dashboard's own rendering code has returned (its widgets are created before this runs)
        window.setTimeout(function () {
            if (scheduledGlobalSegment === pending) { scheduledGlobalSegment = null; }
            var current = readGlobalSegment();
            // A segment the user picked by hand while the dashboard loaded stands.
            if (current === pending.from && current !== pending.value) { applyGlobalSegmentNow(pending.value); }
            if (pending.onApplied) { pending.onApplied(); }
        }, 0);
    }

    // Another dashboard (or page) loads: a change still waiting for the old one is dropped without
    // running its onApplied, so whatever it owed (e.g. restoring the user's segment) stays owed.
    function forgetRenderedDashboard() {
        renderedDashboard = null;
        pendingGlobalSegment = null;
        scheduledGlobalSegment = null;
    }

    // Whether setting the hash segment to `value` changes the segment Matomo's pages go by (MatomoUrl.parsed), which
    // is what reloads the dashboard. The hash wins over the query string, and an empty segment is dropped from the
    // hash, so a segment in the query string (a bookmark, a link) shows through again.
    function hashSegmentChangeReloads(value) {
        var mu = matomoUrl();
        if (!mu || typeof mu.updateHash !== 'function' || !mu.parsed || !mu.parsed.value || !mu.urlParsed || !mu.urlParsed.value) {
            return false;
        }
        return (value || querySegment()) !== pageSegment();
    }

    // A global segment change will reload the whole dashboard right away: it waits for the dashboard to render or
    // is about to run, and it changes the segment Matomo's pages go by. Not when the user picked another segment
    // meanwhile (that one stands).
    function globalSegmentChangeAhead() {
        var ahead = pendingGlobalSegment || scheduledGlobalSegment;
        return ahead !== null && readGlobalSegment() === ahead.from && hashSegmentChangeReloads(ahead.value);
    }

    // A later decision found nothing to change: a change still waiting would overwrite it.
    function cancelPendingGlobalSegment() {
        pendingGlobalSegment = null;
    }

    // Set the global segment to `value` ('' clears it), right away or once the dashboard has
    // rendered; `onApplied` runs once it has been set. Returns true if it changed (or will change)
    // the hash, which reloads the widgets.
    function applyGlobalSegment(value, onApplied) {
        if (!dashboardRendered()) {
            pendingGlobalSegment = { value: value, from: readGlobalSegment(), onApplied: onApplied || null };
            return true;
        }
        var changed = applyGlobalSegmentNow(value);
        if (onApplied) { onApplied(); }
        return changed;
    }

    // Hash-only via MatomoUrl (no full page reload), keeping period/date and the rest of the hash,
    // exactly like the native selector. Returns true if it changed the hash.
    function applyGlobalSegmentNow(value) {
        segmentLeftAtTop = topBefore = value || querySegment();
        var mu = matomoUrl();
        if (mu && typeof mu.updateHash === 'function' && mu.hashParsed && mu.hashParsed.value) {
            mu.updateHash(window.$.extend({}, hashParams(), { segment: value }));
            return true;
        }
        return false;
    }

    // What the global segment should be for the active dashboard's settings.
    //   drive=false -> no default here: leave the user's segment alone.
    //   drive=true  -> value is the raw segment to enforce ('' = __none__ default = all data).
    FeinwerkDashboardSegment.desiredGlobalForSettings = function () {
        var a = this.settings.defaultAction;
        if (!a) { return { drive: false, value: '' }; }
        if (a.action === 'remove') { return { drive: true, value: '' }; }
        if (a.action === 'set')    { return { drive: true, value: guardSegment(a.segment) }; }
        return { drive: false, value: '' };
    };

    // The segment syncGlobalSegmentForDashboard() would put at the top now, or null when it changes nothing.
    FeinwerkDashboardSegment.globalSegmentTarget = function () {
        var desired = this.desiredGlobalForSettings();
        var current = readGlobalSegment();
        if (desired.drive) { return current === desired.value ? null : desired.value; }
        if (this.appliedSegment === null) { return null; }
        var target = this.baselineSegment || '';
        return current === target ? null : target;
    };

    // The user's own segment that was at the top before Matomo's editor put a new one there, null at any other time. It
    // goes back there instead of the default.
    var ownSegmentBefore = null;

    // The settings of the dashboard just entered are known: the global segment follows them, then the widget loads
    // that waited go out, or are dropped where the new segment at the top makes Matomo reload every widget anyway.
    // Without waiting loads the earlier way stays: `reloadRendered` reloads what was rendered before.
    function settleAfterSettings(reloadRendered) {
        entryApplied = dashboardEntry;
        var own = ownSegmentBefore;
        ownSegmentBefore = null;
        var picked = own === null && userPickedSegment(); // while the settings were on their way
        var target = own === null ? FeinwerkDashboardSegment.globalSegmentTarget() : own;
        var reloads = target !== null && hashSegmentChangeReloads(target);
        markSettingsKnown();
        var held = takeHeldLoads();
        var changed = false;
        try {
            changed = own === null ? !picked && FeinwerkDashboardSegment.syncGlobalSegmentForDashboard() : applyGlobalSegment(own);
        } catch (e) {
            if (window.console) { window.console.error('FeinwerkDashboardSegment default segment', e); }
        }
        if (held.length) {
            if (changed && reloads) { leaveToReload(held); } else { sendHeldLoads(held); }
            return;
        }
        if (changed) { return; }
        // the picked segment is in what Matomo loaded; only the widgets with settings of their own lack them
        if (picked) { FeinwerkDashboardSegment.reloadOverriddenWidgets(); } else { reloadRendered(); }
    }

    // Apply the active dashboard's default to the global segment. Returns true if it changed the
    // global segment (which reloads the widgets, so the caller must NOT also reload them).
    FeinwerkDashboardSegment.syncGlobalSegmentForDashboard = function () {
        var desired = this.desiredGlobalForSettings();
        var current = readGlobalSegment();
        if (!desired.drive) {
            return this.restoreBaselineSegment(); // no default here -> restore the user's baseline
        }
        // the user's own segment, taken on every entry while no default drives the top (a
        // segment picked by hand between two defaulted dashboards is the one to come back to)
        if (this.appliedSegment === null || this.baselineSegment === null) {
            this.baselineSegment = current;
            drivenSegments = [];
        }
        this.appliedSegment = desired.value;
        var driven = desired.value || querySegment();
        if (drivenSegments.indexOf(driven) === -1) { drivenSegments.push(driven); }
        rememberDriveState();
        if (current === desired.value) { // already correct -> no reload
            segmentLeftAtTop = pageSegment(); // the default from now on, also where the user had picked it before
            pickedOnDashboard = false;
            cancelPendingGlobalSegment();
            return false;
        }
        return applyGlobalSegment(desired.value);
    };

    // Restore the user's baseline global segment (leaving a defaulted dashboard / entering one
    // without a default). Returns true if it changed the global segment.
    // A restore deferred until a loading dashboard has rendered stays owed (appliedSegment is kept)
    // until it has actually run, so leaving that dashboard early still restores on the next page.
    FeinwerkDashboardSegment.restoreBaselineSegment = function () {
        if (this.appliedSegment === null) { cancelPendingGlobalSegment(); return false; } // we weren't driving anything
        var self = this;
        var owed = this.appliedSegment;
        var target = this.baselineSegment || '';
        if (readGlobalSegment() === target) {
            this.appliedSegment = null;
            rememberDriveState();
            cancelPendingGlobalSegment();
            return false;
        }
        return applyGlobalSegment(target, function () {
            if (self.appliedSegment === owed) { self.appliedSegment = null; rememberDriveState(); } // unless a newer default took over
        });
    };

    // What the plugin drives at the top and the segment to come back to, kept per browser tab (sessionStorage): a
    // reload of a dashboard with a default, or a bookmark of it, would otherwise take the default for the user's own
    // segment. Read once at start; without sessionStorage it lives in memory only.
    var DRIVE_STATE = 'fwdsDriveState';

    function rememberDriveState() {
        try {
            var self = FeinwerkDashboardSegment;
            if (self.appliedSegment === null) {
                window.sessionStorage.removeItem(DRIVE_STATE);
            } else {
                window.sessionStorage.setItem(DRIVE_STATE, JSON.stringify({
                    login: (window.piwik && window.piwik.userLogin) || '',
                    baseline: self.baselineSegment,
                    applied: self.appliedSegment,
                    driven: drivenSegments
                }));
            }
        } catch (e) {
            // in memory only
        }
    }

    // The segments the plugin had put at the top before the reload, the last one at least.
    function drivenBefore(state) {
        var list = Array.isArray(state.driven) ? state.driven.filter(function (x) { return typeof x === 'string'; }) : [];
        var last = state.applied || querySegment();
        return list.indexOf(last) === -1 ? list.concat(last) : list;
    }

    // The kept state counts only where the page shows at the top the segment it says the plugin set: a reload or a
    // bookmark of that dashboard, or a link that kept the segment. A page with another segment (a bookmark, a typed
    // address) keeps its own, and another user in the same tab starts fresh. A bookmark of another dashboard is a link,
    // whatever the plugin has set before.
    FeinwerkDashboardSegment.loadDriveState = function () {
        try {
            var state = JSON.parse(window.sessionStorage.getItem(DRIVE_STATE) || 'null');
            var user = (window.piwik && window.piwik.userLogin) || '';
            if (state && typeof state.applied === 'string' && (state.baseline === null || typeof state.baseline === 'string')
                && state.login === user
                && (loadedByAddress()
                    ? (tabTop() || {}).page === pageName() && pageSegment() === (state.applied || querySegment())
                    : readGlobalSegment() === state.applied || drivenBefore(state).indexOf(pageSegment()) !== -1)
            ) {
                this.appliedSegment = state.applied;
                this.baselineSegment = state.baseline;
                drivenSegments = drivenBefore(state);
            } else if (state) {
                window.sessionStorage.removeItem(DRIVE_STATE);
            }
        } catch (e) {
            // nothing kept
        }
    };

    // ---- settings + segment list fetch ------------------------------------------------------

    // Counts the dashboards (or other pages) entered, so that late answers know the one they belong to is gone.
    var dashboardEntry = 0;
    var entryApplied = 0; // the entry whose settings have been applied

    // Every read of the settings gets a number: an answer that arrives after the answer of a newer read
    // (another dashboard opened, a re-synced copy read again) is stale and must not overwrite it.
    var settingsRead = 0;

    FeinwerkDashboardSegment.fetchSettingsPromise = function (ownErrorUi) {
        var self = this;
        var read = ++settingsRead;
        self.idDashboard = currentDashboardId();
        if (self.idDashboard === null) {
            self.settings = { widgets: {}, defaultAction: null };
            self.sources = [];
            return window.$.Deferred().resolve(self.settings).promise();
        }
        return dsAjax('getSettings', { idDashboard: self.idDashboard, idSite: currentIdSite() }, null, ownErrorUi).then(function (data) {
            if (read === settingsRead) {
                self.settings = {
                    widgets: (data && data.widgets) || {},
                    defaultAction: (data && data.defaultAction) || null
                };
                self.sources = (data && data.sources) || [];
            }
            return self.settings;
        });
    };

    // `callback` runs only for the newest read; a newer one runs its own. A lost read is tried once more. Where a later read
    // of the same dashboard fails (after a sync), the settings applied before stay: without them its widgets would show
    // unfiltered data.
    FeinwerkDashboardSegment.fetchSettings = function (callback, again) {
        var self = this;
        var promise = this.fetchSettingsPromise();
        var read = settingsRead;
        promise.then(function () {
            if (read === settingsRead && callback) { callback(); }
        }, function (xhr) {
            if (read !== settingsRead) { return; }
            if (lostRequest(xhr) && !again) { self.fetchSettings(callback, true); return; }
            if (entryApplied !== dashboardEntry) { self.settings = { widgets: {}, defaultAction: null }; }
            if (callback) { callback(); }
        });
    };

    // The saved segments of the website, read once per page: the website changes only with a new page, and so does the
    // user's own part of the list (Matomo's segment editor loads the page again after a save, a change or a delete). Every
    // widget asks for it, one request answers them all. Where the settings use conditions the list does not know (another
    // user made the segment meanwhile), it is read once more; conditions no saved segment has are asked for only once.
    var segmentsWaiting = null;
    var segmentsFailed = false; // the request failed: widgets go on without names, a menu asks once more
    var askedFor = {};

    // the conditions the settings use, and of those the ones the list lacks and was not asked for yet
    function usedDefinitions() {
        var settings = FeinwerkDashboardSegment.settings;
        var used = settings.defaultAction && settings.defaultAction.action === 'set' ? [settings.defaultAction.segment] : [];
        Object.keys(settings.widgets).forEach(function (id) {
            var entry = settings.widgets[id] || {};
            if (entry.segment && entry.segment.action === 'set') { used.push(entry.segment.segment); }
            if (entry.compare) { used.push(entry.compare.segment); }
        });
        return used.filter(function (d) { return !!d; });
    }
    function missingDefinitions(segments) {
        return usedDefinitions().filter(function (d) {
            return !askedFor['d:' + d] && !segments.some(function (s) { return s.definition === d; });
        });
    }
    function noteAsked(definitions) { definitions.forEach(function (d) { askedFor['d:' + d] = true; }); }

    // `again`: a menu opens; after a failed request it is the moment to try once more
    FeinwerkDashboardSegment.loadSegments = function (callback, again) {
        var missing = this.segments ? missingDefinitions(this.segments) : [];
        if (this.segments && !missing.length) { callback(this.segments); return; }
        if (segmentsWaiting) { segmentsWaiting.push(callback); return; }
        if (!this.segments && segmentsFailed && !again) { callback([]); return; }
        noteAsked(missing);
        var self = this;
        var waiting = segmentsWaiting = [callback];
        var retry = segmentsFailed || missing.length > 0;
        function answer(list) {
            if (segmentsWaiting !== waiting) { return; }
            segmentsWaiting = null;
            if (list) {
                self.segments = list;
                noteAsked(missingDefinitions(list)); // this answer is fresh: what it lacks is no saved segment
            }
            segmentsFailed = !self.segments;
            if (list && retry) { // the names the bars and the button lacked
                window.$('[widgetId]').each(function () { refreshBar(window.$(this)); });
                if (renderDefaultControl) { renderDefaultControl(); }
            }
            waiting.forEach(function (fn) {
                try {
                    fn(self.segments || []);
                } catch (e) {
                    if (window.console) { window.console.error('FeinwerkDashboardSegment segment list', e); }
                }
            });
        }
        dsAjax('getSegments', {}).then(function (list) {
            self.starters = (list || []).filter(function (s) { return !!s.starter; }).map(function (s) {
                return { key: s.starter, name: s.name, definition: s.definition };
            });
            answer((list || []).filter(function (s) { return !s.starter; }).map(function (s) {
                return { definition: s.definition, name: s.name, login: s.login, shared: !!s.shared, deleted: !!s.deleted };
            }));
        }, function () { answer(null); });
    };

    // A saved segment's name; one deleted in Matomo's segment editor that a widget still uses is named as deleted
    FeinwerkDashboardSegment.segmentName = function (definition) {
        var found = null;
        (this.segments || []).forEach(function (s) {
            if (s.definition === definition && (!found || found.deleted)) { found = s; }
        });
        if (!found) { return _pk_translate('FeinwerkDashboardSegment_CustomSegment'); }
        return found.deleted ? _pk_translate('FeinwerkDashboardSegment_DeletedSegment', [found.name]) : found.name;
    };

    // A segment deleted in Matomo's segment editor that a widget or the default still uses (and no saved segment has its
    // conditions): its chip and the default button mark it with a symbol, since a long name may be cut short
    FeinwerkDashboardSegment.isDeletedSegment = function (definition) {
        var deleted = false;
        var saved = false;
        (this.segments || []).forEach(function (s) {
            if (s.definition === definition) { if (s.deleted) { deleted = true; } else { saved = true; } }
        });
        return deleted && !saved;
    };

    // The rows of a segment menu with the current choice as a ticked row of its own where the menu does not offer it (a
    // deleted or a custom segment), right under "No segment (all data)", as the time range menu shows its own range;
    // picking that row changes nothing. `at`: how many rows stand above the segments (2)
    FeinwerkDashboardSegment.withCurrent = function (items, current, at) {
        if (!current || current === NONE || items.some(function (i) { return i.value === current; })) { return items; }
        // no copy symbol on it: a segment for a copy is picked from those the menus offer
        var above = at === undefined ? 2 : at;
        return items.slice(0, above).concat([{ label: this.segmentName(current), value: current, noAction: true }], items.slice(above));
    };

    // The saved segments as menu rows, grouped as in Matomo's segment selector: the user's own first, then the ones other
    // users shared (under "Shared with you"; a super user sees them without that heading), then, for super users, other
    // users' private ones ("Visible to you because you have Super User access"); for super users the tooltip of another
    // user's segment names its author. Segments deleted in Matomo are never offered. A group starts with { group: heading }.
    FeinwerkDashboardSegment.segmentItems = function (segments) {
        var piwik = window.piwik || {};
        var me = String(piwik.userLogin || '');
        var superUser = !!piwik.hasSuperUserAccess && piwik.hasSuperUserAccess !== '0';
        var groups = [[], [], []];
        (segments || []).forEach(function (s) {
            if (s.deleted) { return; }
            var other = s.login !== undefined && s.login !== null && String(s.login) !== me;
            var item = { label: s.name, value: s.definition };
            if (other && superUser) {
                item.title = s.name + ' (' + _pk_translate('General_CreatedByUser', [String(s.login)])
                    + (s.shared ? '' : ', ' + _pk_translate('SegmentEditor_VisibleToSuperUser')) + ')';
            }
            groups[!other ? 0 : (s.shared ? 1 : 2)].push(item);
        });
        var items = groups[0];
        if (groups[1].length) { items = items.concat(superUser ? [] : [{ group: _pk_translate('SegmentEditor_SharedWithYou') }], groups[1]); }
        if (groups[2].length) { items = items.concat([{ group: _pk_translate('SegmentEditor_VisibleToSuperUser') }], groups[2]); }
        return items;
    };

    // What "Use dashboard segment" stands for right now: the segment at the top by its name, "All visits" without one
    FeinwerkDashboardSegment.topSegmentName = function () {
        var top = pageSegment();
        return top ? this.segmentName(savedDefinition(this.segments, top)) : _pk_translate('SegmentEditor_DefaultAllVisits');
    };

    // The rows of the copy menu: "Use dashboard segment" where the original has a segment of its own (a copy that follows
    // the dashboard next to a filtered original), "No segment (all data)", then the saved segments
    FeinwerkDashboardSegment.copyItems = function (instanceId, segments) {
        var items = this.currentWidgetValue(instanceId)
            ? [{ label: _pk_translate('FeinwerkDashboardSegment_InheritDefault'), value: '', sub: this.topSegmentName() }] : [];
        items.push({ label: _pk_translate('FeinwerkDashboardSegment_NoSegment'), value: NONE });
        return items.concat(this.segmentItems(segments));
    };

    // The segment a widget is compared with, by its name; '' without a comparison
    FeinwerkDashboardSegment.comparisonName = function (instanceId) {
        var current = this.currentComparison(instanceId);
        return current === NONE ? _pk_translate('SegmentEditor_DefaultAllVisits') : current && this.segmentName(current);
    };

    // The second line of "Compare with a segment" while the widget has a comparison: its name, or why it shows nothing (the
    // chip has that in its tooltip, which a finger does not open)
    FeinwerkDashboardSegment.comparedNow = function (instanceId) {
        var name = this.comparisonName(instanceId);
        if (this.comparisonRests(instanceId)) { return _pk_translate('FeinwerkDashboardSegment_NotComparedNow'); }
        return name ? _pk_translate('FeinwerkDashboardSegment_ComparedNow', [name]) : null;
    };

    // Whether the comparison of a widget shows nothing right now: the widget shows that very segment, its own or the one at
    // the top (see applyComparison())
    FeinwerkDashboardSegment.comparisonRests = function (instanceId) {
        var current = this.currentComparison(instanceId);
        var own = this.currentWidgetValue(instanceId);
        return current !== '' && sameSegment(current === NONE ? '' : current, own === NONE ? '' : shownWith(own));
    };

    // The rows of the comparison menu: "No comparison", "All visits" and the saved segments, without the segment the widget
    // shows anyway (the current choice stays in the list)
    FeinwerkDashboardSegment.compareItems = function (instanceId, segments) {
        var current = this.currentComparison(instanceId);
        var shown = this.shownSegment(instanceId);
        var items = [{ label: _pk_translate('FeinwerkDashboardSegment_NoComparison'), value: '' }];
        if (shown || current === NONE) { items.push({ label: _pk_translate('SegmentEditor_DefaultAllVisits'), value: NONE }); }
        var above = items.length;
        return this.withCurrent(items.concat(this.segmentItems((segments || []).filter(function (s) {
            return s.definition === current || !shown || !sameSegment(s.definition, shown);
        }))), current, above);
    };

    // The note in the default menu: while no widget on the dashboard has a setting of its own, that single widgets can have
    // a segment
    FeinwerkDashboardSegment.defaultMenuNote = function () {
        var widgets = this.settings.widgets || {};
        var any = Object.keys(widgets).some(function (id) { return !!(widgets[id] && (widgets[id].segment || widgets[id].period || widgets[id].compare)); });
        return any ? null : _pk_translate('FeinwerkDashboardSegment_TableSegmentHint');
    };

    // The first row of the default menu while another segment is at the top: back to the default, by its name
    FeinwerkDashboardSegment.backToLabel = function () {
        var a = this.settings.defaultAction;
        var name = a && a.action === 'set' ? this.segmentName(a.segment) : _pk_translate('SegmentEditor_DefaultAllVisits');
        return _pk_translate('FeinwerkDashboardSegment_BackToSegment', [name]);
    };

    FeinwerkDashboardSegment.reloadAllWidgets = function () {
        window.$('[widgetId]').each(function () { reloadWidgetEl(window.$(this)); });
    };

    // The instance ids whose own settings differ between two reads of a dashboard's settings: changed, new and gone ones.
    function changedWidgets(before, after) {
        var was = (before && before.widgets) || {};
        var now = (after && after.widgets) || {};
        var ids = Object.keys(was).concat(Object.keys(now).filter(function (k) { return !Object.prototype.hasOwnProperty.call(was, k); }));
        return ids.filter(function (k) { return JSON.stringify(was[k] || null) !== JSON.stringify(now[k] || null); });
    }

    // A widget element's instance id: the mark the plugin sets, else the widget's own parameters (a widget the plugin
    // never decorated, for example a graph that got a setting of its own through a sync)
    function segIdOf(el) {
        var id = window.$(el).attr('data-ds-segid');
        if (id) { return id; }
        var widget = widgetObjectOf(el);
        return widget ? instanceIdOf(widget) : '';
    }

    function reloadWidgetsOf(ids) {
        if (!ids.length) { return; }
        window.$('[widgetId]').each(function () {
            if (ids.indexOf(segIdOf(this)) !== -1) { reloadWidgetEl(window.$(this)); }
        });
    }

    // The newest load of each widget instance. Matomo writes a widget's answer into it whenever it comes, so the answer of
    // an older load (for example the first load, still on its way when a sync or a pick loaded the widget again with
    // other settings) would overwrite the newer one. Loads without an instance id (previews) are left as they are, and so
    // are those of two widgets with one id (a layout saved while older Matomo 5 versions showed every widget twice): both
    // need their answer.
    var newestLoad = {};

    function sharesItsId(instanceId) {
        var found = 0;
        window.$('[widgetId]').each(function () { if (segIdOf(this) === instanceId) { found++; } });
        return found > 1;
    }

    function newestOnly(instanceId, onLoaded, onError) {
        if (!instanceId) { return [onLoaded, onError]; }
        var seq = newestLoad[instanceId] = (newestLoad[instanceId] || 0) + 1;
        function only(fn) {
            return typeof fn !== 'function' ? fn : function () {
                if (newestLoad[instanceId] === seq || sharesItsId(instanceId)) { return fn.apply(this, arguments); }
            };
        }
        return [only(onLoaded), only(onError)];
    }

    // Reload only the widgets that carry a per-instance override. Used on open when no dashboard
    // default is set, so untouched widgets (and their own view settings such as the row count) are
    // never needlessly re-rendered by us.
    FeinwerkDashboardSegment.reloadOverriddenWidgets = function () {
        var self = this;
        window.$('[widgetId]').each(function () {
            var id = segIdOf(this);
            if (id && Object.prototype.hasOwnProperty.call(self.settings.widgets, id)) {
                reloadWidgetEl(window.$(this));
            }
        });
    };

    // Widgets rendered before the settings came: only those with settings of their own need another load (the default
    // reaches the others through the segment at the top).
    FeinwerkDashboardSegment.applyToRendered = function () {
        if (Object.keys(this.settings.widgets).length) { this.reloadOverriddenWidgets(); }
    };

    // ---- save -------------------------------------------------------------------------------
    // Each save resolves true once stored and the settings are re-read, false when it did not
    // complete. Failures show the plugin's own notification only: the save failed, or it was stored
    // but the settings could not be re-read (then a reload shows it). It never rejects: ajaxHelper
    // rejects on every failed request, and a rejection nobody handles would surface as a page error.

    // Where the user has left the dashboard meanwhile, nothing follows (the promise stays open): what the caller would
    // reload belongs to the dashboard left, and reading the settings again would overtake the read of the new one.
    // Except on the same dashboard, left and opened again: its settings may have been read before the save was stored.
    // quiet: a failed save shows no error notice (the caller goes on without it); onStored gets the server's answer
    function saveAndRefetch(action, getParams, postParams, quiet, onStored) {
        var entry = dashboardEntry;
        var context = settingsContext();
        function unlessLeft(result) { return entry === dashboardEntry ? result : new Promise(function () {}); }
        return dsAjax(action, getParams, postParams, true).then(function (answer) {
            if (onStored) { onStored(answer); }
            if (entry !== dashboardEntry) {
                if (context === settingsContext()) { FeinwerkDashboardSegment.fetchSettings(applyAfterFetch); }
                return unlessLeft(true);
            }
            var promise = FeinwerkDashboardSegment.fetchSettingsPromise(true);
            var read = settingsRead;
            return promise.then(function () {
                // this read took the place of the one from entering the dashboard, where that has not answered yet
                if (entry === dashboardEntry && entryApplied !== entry && read === settingsRead) { applyAfterFetch(); }
                return unlessLeft(true);
            }, function () {
                if (!quiet && entry === dashboardEntry) { notify(_pk_translate('FeinwerkDashboardSegment_SavedReloadHint'), 'warning'); }
                return unlessLeft(false);
            });
        }, function () {
            if (!quiet) { notifySaveError(); }
            return unlessLeft(false);
        });
    }

    // `quiet`: the caller reports a failure itself
    FeinwerkDashboardSegment.saveWidget = function (instanceId, segment, quiet) {
        var id = this.idDashboard;
        if (id === null || !instanceId) { return window.$.Deferred().resolve(false).promise(); }
        return saveAndRefetch('saveWidgetSegment',
            { idDashboard: id, idSite: currentIdSite(), widgetUniqueId: instanceId },
            { segmentValue: segment }, quiet);
    };

    // `period`: a preset key, a stored time range { period, date } (a copy keeps its original's), or '' to follow the
    // dashboard's time range again; quiet: no error notice when the save fails
    FeinwerkDashboardSegment.saveWidgetPeriod = function (instanceId, period, quiet) {
        var id = this.idDashboard;
        var p = (period && typeof period === 'object') ? period : (period ? presetByKey(period) : null);
        if (id === null || !instanceId || (period && !p)) { return window.$.Deferred().resolve(false).promise(); }
        return saveAndRefetch('saveWidgetPeriod',
            { idDashboard: id, idSite: currentIdSite(), widgetUniqueId: instanceId },
            { periodValue: p ? p.period : '', dateValue: p ? p.date : '' }, quiet);
    };

    // `segment`: a definition, NONE (all visits) or '' (no comparison); `quiet`: the caller reports a failure itself
    FeinwerkDashboardSegment.saveWidgetComparison = function (instanceId, segment, quiet) {
        var id = this.idDashboard;
        if (id === null || !instanceId) { return window.$.Deferred().resolve(false).promise(); }
        return saveAndRefetch('saveWidgetComparison',
            { idDashboard: id, idSite: currentIdSite(), widgetUniqueId: instanceId },
            { segmentValue: segment }, quiet);
    };

    // A copy of a widget takes the original's own time range along. One the server refuses now (stored before it
    // checked time ranges, or a period this Matomo no longer offers) is left out without an error notice: the copy is
    // made without it, as it was before copies took time ranges outside the menu. Resolves true to go on.
    FeinwerkDashboardSegment.copyTimeRange = function (instanceId, period) {
        if (!period || !period.period) { return Promise.resolve(true); }
        return Promise.resolve(this.saveWidgetPeriod(instanceId, { period: period.period, date: period.date }, true))
            .then(function () { return true; });
    };

    FeinwerkDashboardSegment.saveDefault = function (segment) {
        var id = this.idDashboard;
        if (id === null) { return window.$.Deferred().resolve(false).promise(); }
        return saveAndRefetch('saveDashboardDefault',
            { idDashboard: id, idSite: currentIdSite() },
            { segmentValue: segment });
    };

    // Takes the settings of this dashboard over from another website (`source`: { idsite, name }), shows them on the page and
    // says what this website does not have. A refusal (they are here by now, from another tab) shows what there is.
    FeinwerkDashboardSegment.takeOverFrom = function (source) {
        var self = this;
        var id = this.idDashboard;
        if (id === null) { return window.$.Deferred().resolve(false).promise(); }
        this.sources = []; // no second click meanwhile; the settings read next bring what is left to offer
        var stored = false;
        // Matomo's loading sign on the widgets until the answer
        var $waiting = window.$('[widgetId] .widgetContent').not('.loading').addClass('loading');
        return saveAndRefetch('copySettings', { idDashboard: id, idSite: currentIdSite(), fromIdSite: source.idsite }, {}, false, function (answer) {
            stored = true;
            var note = self.takenOverNote(answer || {}, source); // also where the user has left the dashboard meanwhile
            notify(note.message, note.context, note.long);
        }).then(function (saved) {
            $waiting.removeClass('loading');
            if (!saved) {
                if (!stored) { self.fetchSettings(applyAfterFetch); }
                return false;
            }
            self.loadSegments(function () {
                if (renderDefaultControl) { renderDefaultControl(); }
                window.$('[widgetId]').each(function () { refreshBar(window.$(this)); });
            });
            // a new segment at the top makes Matomo load every widget again, those with settings of their own included
            var target = self.globalSegmentTarget();
            var reloads = target !== null && hashSegmentChangeReloads(target);
            if (!(self.syncGlobalSegmentForDashboard() && reloads)) { self.applyToRendered(); }
            return true;
        });
    };

    // What is said after it: { message, context, long } (names left out are more than a glance)
    FeinwerkDashboardSegment.takenOverNote = function (answer, source) {
        var site = htmlText(source.name);
        // each name in quotation marks: one may hold a comma itself
        var left = (answer.leftOut || []).map(function (s) { return _pk_translate('FeinwerkDashboardSegment_QuotedName', [htmlText(s.name)]); }).join(', ');
        if (!left) { return { message: _pk_translate('FeinwerkDashboardSegment_SettingsCopied', [site]), context: 'success', long: false }; }
        var some = answer.widgets || answer.default;
        return {
            message: _pk_translate(some ? 'FeinwerkDashboardSegment_SettingsCopiedExcept' : 'FeinwerkDashboardSegment_NoSettingsCopied', [site, left]),
            context: some ? 'info' : 'warning',
            long: true
        };
    };

    // ---- menus ------------------------------------------------------------------------------
    // One menu at a time (a widget's segment or time range, the dashboard default), all with the same behaviour: a list
    // of options (listbox, aria-selected), Up/Down/Home/End move, Enter or Space picks, Escape closes; after a pick or
    // Escape the focus goes back to the button that opened it, a click outside or Tab closes it. The segment menus have
    // a labelled search field (Down goes into the list, Enter picks the only match). A menu opens under its button and
    // stays inside the window: where it would cross the right edge it lines up with the button's right edge.
    var activeMenu = null;
    var menuSeq = 0;

    function closeActiveMenu(focusOpener) {
        if (activeMenu) { activeMenu.close(focusOpener); }
    }

    // fixed: the menu sits in a maximised widget (Matomo's modal dialog) and is placed in window coordinates there
    function positionMenu($menu, $anchor, fixed) {
        var rect = fixed && $anchor[0] && $anchor[0].getBoundingClientRect ? $anchor[0].getBoundingClientRect() : null;
        var off = rect ? { top: rect.top, left: rect.left } : $anchor.offset();
        var top = off.top + $anchor.outerHeight() + 8; // the gap of Matomo's own dropdowns
        var left = off.left;
        try {
            var margin = 8;
            var $win = window.$(window);
            var viewLeft = rect ? 0 : $win.scrollLeft();
            var viewRight = viewLeft + ((document.documentElement && document.documentElement.clientWidth) || $win.width());
            var width = $menu.outerWidth();
            if (left + width > viewRight - margin) { left = off.left + $anchor.outerWidth() - width; }
            left = Math.max(viewLeft + margin, Math.min(left, viewRight - margin - width));
        } catch (e) {
            left = off.left;
        }
        $menu.css({ position: rect ? 'fixed' : 'absolute', top: top, left: left });
        // in a maximised widget the page does not scroll: the menu ends above the window's lower edge (its list scrolls),
        // never taller than the stylesheet allows
        if (rect && window.innerHeight) {
            var cap = parseFloat($menu.css('max-height')) || Infinity;
            $menu.css('max-height', Math.min(cap, Math.max(160, window.innerHeight - top - 8)) + 'px');
        }
    }

    // options: { label, heading (a visible first line, optional), describe (what the menu is about, for screen readers
    // only, optional), headLink (a first row that is a link, [$el], optional), items: [{label, value, sub (a muted second
    // line, optional), title (tooltip, optional)} or {group: heading}], current, search (placeholder and
    // label, or null), noMatch, note (a muted line under the list, optional), footers (links under the list, [$el]),
    // onPick(value), rowAction: { icon, title, run(value) } (a symbol at the end of each row with a value, for the mouse;
    // the keyboard and screen readers have the same action as a link under the list) }
    function showMenu($opener, options) {
        if (activeMenu && activeMenu.opener === $opener[0]) { closeActiveMenu(true); return; } // the same button again
        closeActiveMenu(false);
        menuAsked++; // a segment menu still waiting for its list does not open over this one

        var listId = 'fwds-menu-' + (++menuSeq);
        var $menu = window.$('<div class="dashboardSegmentMenu"></div>');
        var $list = window.$('<div class="dsMenuList" role="listbox"></div>').attr('id', listId).attr('aria-label', options.label);
        var rows = [];
        var $search = null;
        var $none = null;
        var closed = false;
        var footers = options.footers || [];
        var groups = [];
        var $into = $list;
        var group = null;

        // Matomo shows the buttons in a widget's header only while the pointer or the focus is in the widget: they stay
        // while their menu is open
        function keepButtons(on) { $opener.closest('.reportHeader__widgetControls, .buttons').toggleClass('fwds-menuOpen', on); }
        function visibleRows() {
            return rows.filter(function ($r) { return $r.css('display') !== 'none'; });
        }
        function focusRow(index) {
            var list = visibleRows();
            if (!list.length) { return; }
            list[Math.max(0, Math.min(index, list.length - 1))][0].focus();
        }
        function close(focusOpener) {
            if (closed) { return; }
            closed = true;
            window.$(document).off('mousedown.dsMenu keydown.dsMenu');
            $menu.remove();
            $opener.attr('aria-expanded', 'false');
            keepButtons(false);
            if (activeMenu && activeMenu.opener === $opener[0]) { activeMenu = null; }
            if (focusOpener && $opener[0] && typeof $opener[0].focus === 'function') { $opener[0].focus(); }
        }
        function pick(value) {
            close(true);
            options.onPick(value);
        }

        options.items.forEach(function (it) {
            if (it.group) { // a heading: the rows after it form a group, as in Matomo's segment selector
                var groupId = listId + '-g' + groups.length;
                $into = window.$('<div role="group"></div>').attr('aria-labelledby', groupId)
                    .append(window.$('<div class="dsMenuGroup" role="presentation"></div>')
                        .append(window.$('<span></span>').attr('id', groupId).text(it.group))
                        .append(it.sub ? window.$('<span class="dsItemSub"></span>').attr('id', groupId + '-sub').text(it.sub) : null));
                group = { $el: $into, rows: [], sub: it.sub ? groupId + '-sub' : null };
                groups.push(group);
                $list.append($into);
                return;
            }
            var isActive = (it.value === options.current);
            var $r = window.$('<div class="dashboardSegmentItem" role="option" tabindex="-1"></div>')
                .attr('aria-selected', isActive ? 'true' : 'false')
                .attr('data-label', String(it.label || '').toLowerCase())
                .append(window.$('<span class="dsCheck" aria-hidden="true">✓</span>'))
                .append(window.$('<span class="dsItemLabel"></span>').text(it.label)
                    .append(it.sub ? window.$('<span class="dsItemSub"></span>').text(it.sub) : null));
            if (isActive) { $r.addClass('active'); }
            if (group && group.sub) { $r.attr('aria-describedby', group.sub); } // what a pick in this group does
            if (it.block) { $r.addClass('dsBlockStart'); }
            if (it.title) { $r.attr('title', it.title); }
            if (options.rowAction && it.value && !it.noAction) {
                $r.append(window.$('<span class="dsRowAction" aria-hidden="true"></span>')
                    .addClass(options.rowAction.icon)
                    .attr('title', options.rowAction.title)
                    .on('click', function (e) {
                        e.stopPropagation();
                        close(false);
                        options.rowAction.run(it.value);
                    }));
            }
            $r.on('click', function () { pick(it.value); });
            $r.on('keydown', function (e) {
                var list = visibleRows();
                var at = list.indexOf($r);
                if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    // past the last option: the links below the list ("New segment", "Add a copy ...")
                    if (at >= list.length - 1 && footers.length) { footers[0][0].focus(); } else { focusRow(at + 1); }
                }
                else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    if (at <= 0 && ($search || options.headLink)) { ($search || options.headLink)[0].focus(); } else { focusRow(at - 1); }
                }
                else if (e.key === 'Home') { e.preventDefault(); focusRow(0); }
                else if (e.key === 'End') { e.preventDefault(); focusRow(list.length - 1); }
                else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(it.value); }
            });
            rows.push($r);
            if (group) { group.rows.push($r); }
            $into.append($r);
        });

        var headingId = listId + '-heading';
        if (options.heading) {
            $menu.append(window.$('<div class="dsMenuHeading"></div>').attr('id', headingId).text(options.heading));
        } else if (options.describe) {
            $menu.append(window.$('<div class="fwds-srOnly"></div>').attr('id', headingId).text(options.describe));
            if (!options.search) { $list.attr('aria-describedby', headingId); } // else with the search field
        }
        if (options.headLink) {
            options.headLink.on('keydown', function (e) {
                if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    if ($search) { $search[0].focus(); } else { focusRow(0); }
                } else if (e.key === ' ') { e.preventDefault(); options.headLink.trigger('click'); }
            });
            $menu.append(options.headLink);
        }
        if (options.search) {
            $search = window.$('<input type="text" class="dsMenuSearch browser-default" />')
                .attr('placeholder', options.search)
                .attr('aria-label', options.search)
                .attr('aria-controls', listId);
            if (options.heading || options.describe) { $search.attr('aria-describedby', headingId); }
            $menu.append(window.$('<div class="dsMenuSearchWrap"></div>').append($search));
            $none = window.$('<div class="dsMenuNone" role="status"></div>').hide();
            $search.on('input', function () {
                var q = (this.value || '').toLowerCase();
                var hits = 0;
                rows.forEach(function ($r) {
                    var hit = !q || ($r.attr('data-label') || '').indexOf(q) !== -1;
                    $r.css('display', hit ? '' : 'none');
                    if (hit) { hits++; }
                });
                // a heading's line parts it from the rows above, so the first one on show has none
                var above = visibleRows().some(function ($r) { return !groups.some(function (g) { return g.rows.indexOf($r) !== -1; }); });
                groups.forEach(function (g) {
                    var shown = g.rows.some(function ($r) { return $r.css('display') !== 'none'; });
                    g.$el.css('display', shown ? '' : 'none').toggleClass('dsNoLine', !above);
                    above = above || shown;
                });
                // a search without a match says so ("New segment" stays below it)
                if (hits) { $none.hide().text(''); } else { $none.text(options.noMatch || '').show(); }
            });
            $search.on('keydown', function (e) {
                if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    if (!visibleRows().length && footers.length) { footers[0][0].focus(); } else { focusRow(0); }
                }
                else if (e.key === 'ArrowUp' && options.headLink) { e.preventDefault(); options.headLink[0].focus(); }
                else if (e.key === 'Enter') {
                    e.preventDefault();
                    var list = visibleRows();
                    if (list.length === 1) { list[0].trigger('click'); } else { focusRow(0); }
                }
            });
        }
        $menu.append($list);
        if (options.search) { $menu.append($none); }
        if (options.note) { $menu.append(window.$('<div class="dsMenuNote"></div>').text(options.note)); }
        footers.forEach(function ($link, i) {
            $link.on('click', function () { close(false); });
            $link.on('keydown', function (e) {
                if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    var list = visibleRows();
                    if (i > 0) { footers[i - 1][0].focus(); }
                    else if (list.length) { list[list.length - 1][0].focus(); } else if ($search) { $search[0].focus(); }
                } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    if (footers[i + 1]) { footers[i + 1][0].focus(); }
                } else if (e.key === ' ') { e.preventDefault(); $link.trigger('click'); }
            });
            $menu.append($link);
        });

        // Tab or Shift+Tab anywhere in the menu (option, search, "New segment"): the menu closes and the focus goes to its
        // button first, so the browser moves on to the control after or before that button, not to the end of the page
        $menu.on('keydown', function (e) {
            if (e.key === 'Tab') { close(true); }
            // Escape closes the menu only, not a maximised widget's dialog around it
            else if (e.key === 'Escape' || e.keyCode === 27) { e.preventDefault(); e.stopPropagation(); close(true); }
        });

        // A maximised widget is Matomo's modal dialog: a menu outside it would sit behind it, and the dialog would pull the
        // focus back. There the menu goes into the dialog and is placed in window coordinates.
        var $dialog = $opener.closest('.ui-dialog');
        (($dialog && $dialog.length) ? $dialog : window.$('body')).append($menu);
        positionMenu($menu, $opener, !!($dialog && $dialog.length));
        // opened low on the page: its last links come into view (a menu in full view moves nothing)
        if (!($dialog && $dialog.length) && $menu[0] && typeof $menu[0].scrollIntoView === 'function') { $menu[0].scrollIntoView({ block: 'nearest' }); }
        $opener.attr('aria-expanded', 'true');
        $opener.triggerHandler('mouseleave'); // its tooltip would lie over the menu
        keepButtons(true);
        activeMenu = { opener: $opener[0], close: close };

        window.setTimeout(function () {
            if (closed) { return; }
            window.$(document).on('mousedown.dsMenu', function (e) {
                if ($menu[0] && !$menu[0].contains(e.target) && !($opener[0] && $opener[0].contains(e.target))) { close(false); }
            });
            window.$(document).on('keydown.dsMenu', function (e) {
                if (e.key === 'Escape' || e.keyCode === 27) { e.preventDefault(); close(true); }
            });
            // not on a touch screen: the keyboard would open over the list
            if ($search && !(window.matchMedia && window.matchMedia('(hover: none)').matches)) { $search[0].focus(); return; }
            var current = rows.filter(function ($r) { return $r.hasClass('active'); })[0];
            if (current) { current[0].focus(); } else { focusRow(0); }
        }, 0);
    }

    // Open Matomo's own segment editor (the top-bar selector) so a new saved segment can be created
    // without leaving the dashboard. Only offered when that selector is present on the page.
    function segmentEditorAvailable() {
        return window.$('.segmentationContainer, .add_new_segment').length > 0;
    }
    function openNewSegmentEditor() {
        var $add = window.$('.add_new_segment').first();
        if ($add.length) { $add[0].click(); return; }
        // panel collapsed: open it, then click "add new segment"
        var $toggle = window.$('.segmentationContainer .segmentationTitle, .segmentationContainer .title').first();
        if ($toggle.length) {
            $toggle[0].click();
            window.setTimeout(function () {
                var $a = window.$('.add_new_segment').first();
                if ($a.length) { $a[0].click(); }
            }, 150);
        }
    }

    // The segment menu: inherit, no segment, each saved segment, a search field and a "New segment" link. Our own
    // themed menu rather than Matomo's expandable-select, which is built for in-form use and misbehaves in a floating
    // popover. emptyKey: the label of "nothing chosen" ('' value); a widget inherits the dashboard default, the
    // dashboard default itself has none and uses the segment chosen at the top.
    // A maximised widget is Matomo's modal dialog: Matomo's segment editor would open behind it and a copy could not be
    // placed next to it, so "New segment" and "Add a copy" restore the widget first.
    function leaveMaximised($anchor) {
        var $content = $anchor.closest('.ui-dialog-content');
        if (!$content.length) { return; }
        try { $content.dialog('close'); } catch (e) { /* not a dialog any more */ }
    }

    // A symbol: a class of Matomo's own icon font (not an emoji: without an emoji font a browser shows an empty box) or one
    // drawn above
    function symbol(icon) {
        var $symbol = window.$('<span aria-hidden="true"></span>');
        return icon.charAt(0) === '<' ? $symbol.addClass('fwds-symbol').append(icon) : $symbol.addClass(icon);
    }

    // An action above or below a menu's list
    // `sub`: a muted second line, what the link is set to right now
    function menuLink(className, icon, text, sub) {
        return window.$('<a href="javascript:;" role="button" class="dsLink"></a>').addClass(className)
            .append(symbol(icon))
            .append(window.$('<span class="dsLinkWords"></span>')
                .append(window.$('<span class="dsLinkText"></span>').text(text))
                .append(sub ? window.$('<span class="dsItemSub"></span>').text(sub) : null));
    }

    // "Add a copy with another ..." under a widget's menu: opens the menu for the copy, on the same button
    function copyLink($anchor, textKey, open) {
        var $copy = menuLink('dsAddCopy', 'icon-content-copy', _pk_translate(textKey));
        $copy.on('click', function () {
            closeActiveMenu(false);
            leaveMaximised($anchor);
            window.setTimeout(open, 0); // after this menu has closed
        });
        return $copy;
    }

    // the symbol at the end of a row: a copy with that row's segment or time range at once
    function copySymbol($anchor, titleKey, copyWith) {
        return {
            icon: 'icon-content-copy',
            title: _pk_translate(titleKey),
            run: function (value) {
                leaveMaximised($anchor);
                window.setTimeout(function () { copyWith(value); }, 0);
            }
        };
    }

    // ---- ready-made segments ----------------------------------------------------------------
    // On a website without saved segments the menus offer a few common ones (mobile visitors, visitors from search
    // engines ...); which ones, the server says with the segment list. A pick creates the segment in Matomo, as the
    // user's own one, and goes on with it like any other.
    var STARTER = 'starter:'; // + key: the value of such a row
    var creating = {};        // key => the request on its way: a second pick meanwhile waits for the same one
    var createdHere = {};     // conditions of the segments created since the page loaded

    FeinwerkDashboardSegment.starterItems = function () {
        if (!this.starters || !this.starters.length) { return []; }
        return [{ group: _pk_translate('FeinwerkDashboardSegment_ReadyMadeSegments'), sub: _pk_translate('FeinwerkDashboardSegment_ReadyMadeSegmentsNote') }]
            .concat(this.starters.map(function (o) { return { label: o.name, value: STARTER + o.key }; }));
    };

    // Resolves with { definition, later } of the segment now saved in Matomo (later: its figures come with the next
    // archiving run only), or null (the user was told)
    FeinwerkDashboardSegment.createStarter = function (key) {
        var self = this;
        if (creating[key]) { return creating[key]; }
        creating[key] = dsAjax('createStarterSegment', { idSite: currentIdSite() }, { starterKey: key }, true).then(function (s) {
            delete creating[key];
            if (!s || !s.definition) { notifySaveError(); return null; }
            self.starters = (self.starters || []).filter(function (o) { return o.key !== key; });
            self.segments = (self.segments || []).filter(function (o) { return o.definition !== s.definition; })
                .concat([{ definition: s.definition, name: s.name, login: s.login, shared: !!s.shared, deleted: false }]);
            createdHere[s.definition] = true;
            return { definition: s.definition, later: !!s.later };
        }, function () {
            delete creating[key];
            notifySaveError();
            return null;
        });
        return creating[key];
    };

    // The pick of a row goes on: go(definition, created), after the ready-made segment the row stands for was created
    // (created: { later }, else null). Not when the user has left the dashboard meanwhile. $anchor: the button of the menu;
    // its widget shows Matomo's loading sign until the answer, and the same pick once more meanwhile changes nothing.
    FeinwerkDashboardSegment.withDefinition = function (value, go, $anchor) {
        if (String(value).indexOf(STARTER) !== 0) { go(value, null); return Promise.resolve(); }
        var entry = dashboardEntry;
        var button = $anchor[0];
        var $content = $anchor.closest('[widgetId]').find('.widgetContent');
        if (button.fwdsCreating === value) { return Promise.resolve(); }
        button.fwdsCreating = value;
        $content.addClass('loading');
        return this.createStarter(String(value).slice(STARTER.length)).then(function (created) {
            if (button.fwdsCreating === value) { // not while a later pick of another row is on its way
                button.fwdsCreating = null;
                $content.removeClass('loading');
            }
            if (created && entry === dashboardEntry) { go(created.definition, created); }
        });
    };

    function createdNote(created, otherwise, definition) {
        return _pk_translate(created.later ? 'FeinwerkDashboardSegment_NewSegmentLater' : otherwise,
            [htmlText(FeinwerkDashboardSegment.segmentName(definition))]);
    }

    // What a segment menu lists, as soon as the list is there: open(segments, starterRows). Not after the user has left the
    // dashboard (a pick would go to the next one) or has opened another menu meanwhile, and once after an impatient second
    // click; not on a dashboard shared read-only, either.
    var menuAsked = 0;
    FeinwerkDashboardSegment.forSegmentMenu = function (open) {
        var entry = dashboardEntry;
        var asked = ++menuAsked;
        FeinwerkDashboardSegment.loadSegments(function (segments) {
            if (entry !== dashboardEntry || asked !== menuAsked || isReadOnlyDashboard()) { return; }
            open(segments, FeinwerkDashboardSegment.starterItems());
        }, true);
    };

    function hasSaved(segments) {
        return (segments || []).some(function (s) { return !s.deleted; });
    }

    // Under an empty list: why it is empty
    function segmentsNote(segments) {
        if (hasSaved(segments)) { return null; }
        return _pk_translate(segmentsFailed ? 'FeinwerkDashboardSegment_SegmentsNotLoaded' : 'FeinwerkDashboardSegment_NoSavedSegments');
    }

    // extras: { newFor: function () returning the widget's instance id or 'default', copy: function () (asks for the
    // segment of the copy), copyWith: function (segment), atTop: the segment at the top where it is not the default,
    // sources: the websites whose settings this one can take over, takeOver: function (one of them),
    // compare: function () (asks for the segment to compare with), comparedNow: the line that names the current one or null, comparable: function (segments, starterRows) (whether there
    // is one), backToDefault: function (), nameInherited: true (a widget's menu: "Use dashboard segment" names the segment it
    // stands for now), note: a muted line under the list }

    function openSegmentMenu($anchor, current, onPick, emptyKey, label, extras) {
        extras = extras || {};
        FeinwerkDashboardSegment.forSegmentMenu(function (segments, starterRows) {
            var items = [
                { label: _pk_translate(emptyKey || 'FeinwerkDashboardSegment_InheritDefault'), value: '' },
                { label: _pk_translate('FeinwerkDashboardSegment_NoSegment'), value: NONE }
            ];
            if (extras.nameInherited) { items[0].sub = FeinwerkDashboardSegment.topSegmentName(); }
            var offered = items.concat(FeinwerkDashboardSegment.segmentItems(segments), starterRows);
            items = FeinwerkDashboardSegment.withCurrent(offered, current);
            var kept = items.length > offered.length;

            var footers = [];
            var describe = null;
            var $back = null;
            if (extras.backToDefault) {
                // one way back, by the default's name, as the first row; which segment is at the top now, and that way
                // back, are said to screen readers with the search field (the segment selector next to the button shows
                // the segment; arrow up from the search field reaches the way back)
                describe = _pk_translate('FeinwerkDashboardSegment_SegmentAtTop', [extras.atTop
                    ? FeinwerkDashboardSegment.segmentName(savedDefinition(segments, extras.atTop))
                    : _pk_translate('SegmentEditor_DefaultAllVisits')]) + '. ' + FeinwerkDashboardSegment.backToLabel();
                $back = menuLink('dsBackToDefault', 'icon-replay', FeinwerkDashboardSegment.backToLabel());
                $back.on('click', function () {
                    closeActiveMenu(true);
                    extras.backToDefault();
                });
            }
            if (segmentEditorAvailable()) {
                var $new = menuLink('dsNewSegment', 'icon-add', _pk_translate('FeinwerkDashboardSegment_NewSegment'));
                $new.on('click', function () {
                    leaveMaximised($anchor);
                    if (extras.newFor) { FeinwerkDashboardSegment.startNewSegmentFor(extras.newFor()); }
                    openNewSegmentEditor();
                });
                footers.push($new);
            }
            if (extras.compare && extras.comparable(segments, starterRows)) {
                var $compare = menuLink('dsCompareWith', COMPARE, _pk_translate('FeinwerkDashboardSegment_CompareWithSegment'), extras.comparedNow);
                $compare.on('click', function () {
                    closeActiveMenu(false);
                    window.setTimeout(extras.compare, 0); // after this menu has closed
                });
                footers.push($compare);
            }
            if (extras.sources && extras.sources.length) {
                var one = extras.sources.length === 1 ? extras.sources[0] : null;
                var $take = menuLink('dsTakeOver', 'icon-content-copy', one
                    ? _pk_translate('FeinwerkDashboardSegment_CopySettingsFrom', [one.name])
                    : _pk_translate('FeinwerkDashboardSegment_CopySettingsFromWebsite'));
                $take.on('click', function () {
                    closeActiveMenu(!!one);
                    if (one) { extras.takeOver(one); } else { window.setTimeout(function () { openSourceMenu($anchor, extras.sources, extras.takeOver); }, 0); }
                });
                footers.push($take);
            }
            // only where there is a segment to choose for the copy
            if (extras.copy && (hasSaved(segments) || starterRows.length)) { footers.push(copyLink($anchor, 'FeinwerkDashboardSegment_AddCopyWithSegment', extras.copy)); }
            showMenu($anchor, {
                label: label || _pk_translate('FeinwerkDashboardSegment_PickSegment'),
                describe: describe,
                headLink: $back,
                rowAction: extras.copyWith ? copySymbol($anchor, 'FeinwerkDashboardSegment_CopyWithThisSegment', function (value) {
                    FeinwerkDashboardSegment.withDefinition(value, extras.copyWith, $anchor);
                }) : null,
                items: items,
                current: current,
                search: hasSaved(segments) ? _pk_translate('FeinwerkDashboardSegment_SearchSegments') : null,
                noMatch: _pk_translate('FeinwerkDashboardSegment_NoMatchingSegment'),
                note: (starterRows.length ? null : segmentsNote(segments)) || extras.note || null, // the offer explains itself
                footers: footers,
                // the row of a current choice the menu does not offer keeps it: nothing to save, no reload; in the default
                // menu while another segment is at the top it leads back to the default, as a pick of the current row does
                onPick: function (value) {
                    if (!(kept && value === current)) { FeinwerkDashboardSegment.withDefinition(value, onPick, $anchor); return; }
                    if (extras.backToDefault) { extras.backToDefault(); }
                }
            });
        });
    }

    // Several websites have settings for this dashboard: which one's to take over, on the same button
    function openSourceMenu($anchor, sources, takeOver) {
        showMenu($anchor, {
            label: _pk_translate('FeinwerkDashboardSegment_CopySettingsFromWebsite'),
            heading: _pk_translate('FeinwerkDashboardSegment_CopySettingsFromWebsite'),
            items: sources.map(function (site) { return { label: site.name, value: site }; }),
            search: sources.length > 8 ? _pk_translate('FeinwerkDashboardSegment_SearchWebsites') : null,
            noMatch: _pk_translate('FeinwerkDashboardSegment_NoMatchingWebsite'),
            onPick: takeOver
        });
    }

    // ---- a segment made with "New segment" goes to the widget (or the default) it was made for ----------------
    // Matomo's segment editor saves and then loads the whole page again with the new segment at the top. Its mark is the
    // counter `updated` in the query string, which goes up by one. A short note in sessionStorage, written when
    // "New segment" is clicked, says for which widget or default it was meant and what was at the top before; on the
    // next entry of that dashboard the new segment goes there and the top goes back. The note lives 15 minutes and is
    // read once.
    var NEW_SEGMENT_NOTE = 'fwdsNewSegmentFor';

    // A save reloads the page right after Matomo's editor closes; the page starting to unload tells a save from a close.
    var leavingPage = false;
    var leavingWatched = false;

    // `at`: only the note written at that time (a later "New segment" writes its own)
    function forgetNewSegmentNote(at) {
        try {
            if (at !== undefined) {
                var note = JSON.parse(window.sessionStorage.getItem(NEW_SEGMENT_NOTE) || 'null');
                if (!note || note.at !== at) { return; }
            }
            window.sessionStorage.removeItem(NEW_SEGMENT_NOTE);
        } catch (e) { /* nothing to forget */ }
    }

    // The editor closed without a save (its close button, Escape, a click outside), or never opened: the note goes, so
    // a segment saved later through Matomo's own editor is not handed to the widget.
    function watchNewSegmentEditor(noteAt) {
        leavingPage = false; // a download may have set it without the page going away
        if (!leavingWatched && typeof window.addEventListener === 'function') {
            leavingWatched = true;
            window.addEventListener('beforeunload', function () { leavingPage = true; });
        }
        var started = Date.now();
        var seen = false;
        var timer = window.setInterval(function () {
            var open = window.$('.segment-element:visible').length > 0;
            if (open) { seen = true; }
            var waited = Date.now() - started;
            if ((seen && !open) || (!seen && waited > 10000) || waited > 15 * 60 * 1000) {
                window.clearInterval(timer);
                window.setTimeout(function () { if (!leavingPage) { forgetNewSegmentNote(noteAt); } }, 1500);
            }
        }, 400);
    }

    FeinwerkDashboardSegment.startNewSegmentFor = function (target) {
        watchNewSegmentEditor(rememberNewSegmentFor(target));
    };

    // Returns the note's time, which identifies it.
    function rememberNewSegmentFor(target) {
        var at = Date.now();
        try {
            window.sessionStorage.setItem(NEW_SEGMENT_NOTE, JSON.stringify({
                idSite: String(currentIdSite()),
                idDashboard: String(currentDashboardId()),
                target: target,
                before: readGlobalSegment(),
                updated: updatedCount(),
                // the top shows a segment of the user's own (picked, or from a link), not the default
                own: !defaultIsAtTop() && (pickedOnDashboard || linkedEntry),
                // the segment to come back to while a default drives the top, else none
                baseline: FeinwerkDashboardSegment.appliedSegment !== null ? FeinwerkDashboardSegment.baselineSegment : null,
                at: at
            }));
        } catch (e) {
            // without sessionStorage "New segment" only opens Matomo's editor, as before
        }
        return at;
    }

    function updatedCount() {
        return parseInt((window.broadcast && window.broadcast.getValueFromUrl('updated')) || '', 10) || 0;
    }

    function takeNewSegmentNote() {
        var note = null;
        try {
            note = JSON.parse(window.sessionStorage.getItem(NEW_SEGMENT_NOTE) || 'null');
            window.sessionStorage.removeItem(NEW_SEGMENT_NOTE);
        } catch (e) {
            return null;
        }
        if (!note || note.idSite !== String(currentIdSite()) || note.idDashboard !== String(currentDashboardId())) { return null; }
        if (!(Date.now() - note.at < 15 * 60 * 1000)) { return null; }
        if (!(updatedCount() > note.updated)) { return null; } // not after a save
        var segment = readGlobalSegment();
        if (!segment || segment === note.before) { return null; }
        note.segment = segment;
        return note;
    }

    // Whether a saved definition is the segment read from the URL (the URL may hold it decoded).
    function sameSegment(definition, segment) {
        var d = String(definition || '');
        var decoded = d;
        try { decoded = decodeURIComponent(d); } catch (e) { /* keep d */ }
        return d === segment || decoded === segment || guardSegment(d) === segment;
    }

    // The saved definition for a segment read from the URL.
    function savedDefinition(segments, segment) {
        var found = segment;
        (segments || []).forEach(function (s) {
            if (sameSegment(s.definition, segment)) { found = String(s.definition || ''); }
        });
        return found;
    }

    // Runs at dashboard entry before the default is applied; calls done() when the entry may go on.
    FeinwerkDashboardSegment.applyNewSegmentNote = function (done) {
        var self = this;
        var note = takeNewSegmentNote();
        if (!note) { done(); return; }
        self.loadSegments(function (segments) {
            var definition = savedDefinition(segments, note.segment);
            var save = note.target === 'default' ? self.saveDefault(definition) : self.saveWidget(note.target, definition);
            save.then(function (saved) {
                if (saved) {
                    var name = htmlText(self.segmentName(definition));
                    notify(note.target === 'default'
                        ? _pk_translate('FeinwerkDashboardSegment_NewSegmentIsDefault', [name])
                        : _pk_translate('FeinwerkDashboardSegment_NewSegmentForWidget', [name]), 'success');
                    var $w = window.$('[data-ds-segid="' + String(note.target).replace(/[^A-Za-z0-9_-]/g, '') + '"]');
                    if (note.target !== 'default' && $w.length && $w[0].scrollIntoView) {
                        window.setTimeout(function () { $w[0].scrollIntoView({ block: 'nearest' }); }, 1500);
                    }
                }
                if (saved && note.own && note.target !== 'default' && readGlobalSegment() === note.segment) {
                    keepSegmentAtTop();
                    ownSegmentBefore = note.before;
                } else if (saved) {
                    // As if the editor had not changed the top: the plugin now drives the new segment (a widget's: only
                    // until the restore of this entry puts the top back), and the user's own segment from before the
                    // editor is the one to come back to (without an earlier default the note
                    // has no baseline, then the segment at the top before the editor is the user's).
                    self.appliedSegment = note.segment;
                    drivenSegments = [note.segment];
                    self.baselineSegment = (note.baseline !== null && note.baseline !== undefined) ? note.baseline : note.before;
                    rememberDriveState();
                }
                done();
            });
        });
    };

    // ---- a copy of a widget with another segment, right below it -----------------------------------------------
    // Matomo's own dashboard API adds the widget (dashboard('addWidget')); the copy gets its
    // instance id and its segment (and the original's time range) before its first load, moves under the original, and
    // a parameter change makes Matomo save that order in the layout.
    // `change`: { segment } (a definition, NONE or '' = the dashboard's) or { period } (a key of the time range menu or
    // '' = the dashboard's); the rest is as in the original.
    FeinwerkDashboardSegment.addCopyOf = function (widget, change) {
        var self = this;
        var $orig = widget.element;
        var $area = window.$('#dashboardWidgetsArea');
        var $col = $orig.closest('.col');
        if (!$area.length || !$col.length || typeof $area.dashboard !== 'function') { return Promise.resolve(false); }
        var id = newInstanceId();
        var original = instanceIdOf(widget);
        var withPeriod = change.period !== undefined;
        var segment = withPeriod ? self.currentWidgetValue(original) : change.segment;
        var period = withPeriod ? change.period : self.periodFor(original); // a time range outside the menu too
        // the comparison goes along, except with the segment the copy shows itself
        var compare = self.currentComparison(original);
        if (compare && compare === segment) { compare = ''; }
        var params = window.$.extend({}, widget.widgetParameters);
        delete params.segment;
        params.dsSegId = id;
        // nothing stays behind for a copy that does not come; the caller tells the user, once
        function forget() {
            if (segment) { self.saveWidget(id, '', true); }
            if (period) { self.saveWidgetPeriod(id, '', true); }
            if (compare) { self.saveWidgetComparison(id, '', true); }
            return false;
        }
        return self.saveWidget(id, segment, true).then(function (saved) {
            if (!saved) { return forget(); }
            if (!withPeriod) { return self.copyTimeRange(id, period); }
            return period ? self.saveWidgetPeriod(id, period, true).then(function (ok) { return ok || forget(); }) : true;
        }).then(function (saved) {
            if (!saved || !compare) { return saved; }
            return self.saveWidgetComparison(id, compare, true).then(function (ok) { return ok || forget(); });
        }).then(function (saved) {
            if (!saved) { return false; }
            var before = $col.children('[widgetId]').length;
            $area.dashboard('addWidget', widget.uniqueId, $col.index() + 1, params, false, false);
            var $copy = $col.children('[widgetId]').last();
            if ($col.children('[widgetId]').length <= before || !$copy.length) { return forget(); }
            $copy.insertAfter($orig);
            // addWidget saved the layout with the copy at the end of the column; a parameter change saves the new order,
            // a moment later so it does not overtake that save
            window.setTimeout(function () {
                try { $copy.dashboardWidget('setParameters', { dsSegId: id }); } catch (e) { /* saved with the next change */ }
            }, 800);
            if ($copy[0] && typeof $copy[0].scrollIntoView === 'function') { $copy[0].scrollIntoView({ block: 'nearest' }); }
            if (withPeriod) {
                notify(period ? _pk_translate('FeinwerkDashboardSegment_CopyAddedPeriod', [_pk_translate(presetByKey(period).label)])
                    : _pk_translate('FeinwerkDashboardSegment_CopyAddedFollowingPeriod'), 'success');
            } else {
                notify(segment === '' ? _pk_translate('FeinwerkDashboardSegment_CopyAddedFollowing')
                    : _pk_translate('FeinwerkDashboardSegment_CopyAdded', [htmlText(segment === NONE ? _pk_translate('FeinwerkDashboardSegment_NoSegment') : self.segmentName(segment))]), 'success');
            }
            return true;
        });
    };

    // `created`: the copy's segment was created for it (withDefinition)
    function addCopy(widget, change, created) {
        FeinwerkDashboardSegment.addCopyOf(widget, change).then(function (added) {
            if (!added) { notifySaveError(); return; }
            if (created && created.later) { notify(createdNote(created, '', change.segment), 'info'); }
        });
    }

    function openCopyMenu($anchor, widget) {
        FeinwerkDashboardSegment.forSegmentMenu(function (segments, starterRows) {
            var items = FeinwerkDashboardSegment.copyItems(instanceIdOf(widget), segments).concat(starterRows);
            showMenu($anchor, {
                label: _pk_translate('FeinwerkDashboardSegment_SegmentForCopy'),
                heading: _pk_translate('FeinwerkDashboardSegment_SegmentForCopy'),
                items: items,
                current: FeinwerkDashboardSegment.currentWidgetValue(instanceIdOf(widget)) || null, // the original's own
                search: hasSaved(segments) ? _pk_translate('FeinwerkDashboardSegment_SearchSegments') : null,
                noMatch: _pk_translate('FeinwerkDashboardSegment_NoMatchingSegment'),
                note: starterRows.length ? null : segmentsNote(segments),
                footers: [],
                onPick: function (value) {
                    FeinwerkDashboardSegment.withDefinition(value, function (definition, created) { addCopy(widget, { segment: definition }, created); }, $anchor);
                }
            });
        });
    }

    // ---- a widget compared with a second segment ---------------------------------------------------------------

    function openCompareMenu($anchor, widget) {
        FeinwerkDashboardSegment.forSegmentMenu(function (segments, starterRows) {
            var current = FeinwerkDashboardSegment.currentComparison(instanceIdOf(widget));
            showMenu($anchor, {
                label: _pk_translate('FeinwerkDashboardSegment_SegmentToCompare'),
                heading: _pk_translate('FeinwerkDashboardSegment_SegmentToCompare'),
                items: FeinwerkDashboardSegment.compareItems(instanceIdOf(widget), segments).concat(starterRows),
                current: current,
                search: hasSaved(segments) ? _pk_translate('FeinwerkDashboardSegment_SearchSegments') : null,
                noMatch: _pk_translate('FeinwerkDashboardSegment_NoMatchingSegment'),
                note: starterRows.length ? null : segmentsNote(segments),
                footers: [],
                onPick: function (value) {
                    if (value === current) { return; }
                    FeinwerkDashboardSegment.withDefinition(value, function (definition, created) {
                        FeinwerkDashboardSegment.saveWidgetComparison(ensureInstanceId(widget), definition).then(function (saved) {
                            if (!saved) { return; }
                            refreshBar(widget.element);
                            reloadWidgetEl(widget.element);
                            if (created) {
                                notify(createdNote(created, 'FeinwerkDashboardSegment_NewSegmentToCompare', definition), created.later ? 'info' : 'success');
                            }
                        });
                    }, $anchor);
                }
            });
        });
    }

    function openPeriodMenu($anchor, current, onPick, widget) {
        showMenu($anchor, {
            label: _pk_translate('FeinwerkDashboardSegment_PickPeriod'),
            items: FeinwerkDashboardSegment.periodItems(current, instanceIdOf(widget)),
            current: current,
            search: null,
            rowAction: copySymbol($anchor, 'FeinwerkDashboardSegment_CopyWithThisPeriod', function (key) { addCopy(widget, { period: key }); }),
            footers: [copyLink($anchor, 'FeinwerkDashboardSegment_AddCopyWithPeriod', function () { openPeriodCopyMenu($anchor, widget); })],
            onPick: onPick
        });
    }

    function openPeriodCopyMenu($anchor, widget) {
        showMenu($anchor, {
            label: _pk_translate('FeinwerkDashboardSegment_PeriodForCopy'),
            heading: _pk_translate('FeinwerkDashboardSegment_PeriodForCopy'),
            items: FeinwerkDashboardSegment.periodCopyItems(instanceIdOf(widget)),
            current: FeinwerkDashboardSegment.currentPeriodKey(instanceIdOf(widget)) || null, // the original's own
            search: null,
            footers: [],
            onPick: function (key) { addCopy(widget, { period: key }); }
        });
    }

    // ---- "current overrides" bar (chips) ----------------------------------------------------

    var chipSeq = 0;
    function makeChip(typeClass, iconClass, label, removeTitle, onRemove, tooltip) {
        var $chip = window.$('<span class="dashboardSegmentChip"></span>').addClass(typeClass);
        // the chip's full text (name, or a time range with its dates) for screen readers, read with its x
        var descId = 'fwds-chip-' + (++chipSeq);
        $chip.append(window.$('<span class="fwds-srOnly"></span>').attr('id', descId).text(tooltip || label));
        $chip.append(symbol(iconClass).addClass('dashboardSegmentChipIcon'));
        // the full name as tooltip (a long one is cut with an ellipsis), for a time range also its dates
        $chip.append(window.$('<span class="dashboardSegmentChipLabel" aria-hidden="true"></span>').text(label).attr('title', tooltip || label));
        if (onRemove) { // read-only (subscribed) dashboards show the chip without a remove control
            var $x = window.$('<a href="javascript:;" role="button" class="dashboardSegmentRemove"></a>')
                .attr('title', removeTitle)
                .attr('aria-label', removeTitle)
                .attr('aria-describedby', descId)
                .append(window.$('<span aria-hidden="true">×</span>'));
            // removed by keyboard (a click without a mouse: no click count): refreshBar() rebuilds the bar, so the caller
            // puts the focus back into the widget
            $x.on('click', function (e) { e.stopPropagation(); onRemove(!e.detail); });
            $x.on('keydown', function (e) { if (e.key === ' ') { e.preventDefault(); $x.trigger('click'); } });
            $chip.append($x);
        }
        return $chip;
    }

    // After a chip was removed by keyboard: the x of the chip of that kind if there is one now (a segment chip's x leads
    // to the "No segment (all data)" chip), else the widget's button for it.
    function focusAfterRemove($el, chipClass, buttonClass) {
        var $target = $el.find('.dashboardSegmentChip.' + chipClass + ' .dashboardSegmentRemove').first();
        if (!$target.length) { $target = $el.find('.' + buttonClass).first(); }
        if ($target.length && typeof $target[0].focus === 'function') { $target[0].focus(); }
    }

    function refreshBar($el) {
        var $bar = $el.find('.dashboardSegmentBar').first();
        if (!$bar.length) { return; }
        var instanceId = $el.attr('data-ds-segid') || '';
        // a chip's x with the keyboard focus (the widget reloads and rebuilds its bar after a removal): the x of the
        // chip of that kind gets it back after the rebuild
        var focusedKind = null;
        var focused = document.activeElement;
        if (focused && $bar[0] && typeof $bar[0].contains === 'function' && $bar[0].contains(focused)) {
            var $focused = window.$(focused).closest('.dashboardSegmentChip');
            focusedKind = ['is-period', 'is-compare', 'is-segment'].filter(function (kind) { return $focused.hasClass(kind); })[0] || null;
        }
        $bar.empty();
        var any = false;

        // a chip's x: `save` removes the setting, then the widget loads again; none on a dashboard shared read-only
        function removal(save, chipClass, buttonClass) {
            return isReadOnlyDashboard() ? null : function (byKeyboard) {
                save().then(function (saved) {
                    if (!saved) { return; }
                    refreshBar($el);
                    if (byKeyboard) { focusAfterRemove($el, chipClass, buttonClass); }
                    reloadWidgetEl($el);
                });
            };
        }

        // segment chip: the widget's own segment, or its own "No segment (all data)"; none while it inherits
        var segVal = FeinwerkDashboardSegment.currentWidgetValue(instanceId);
        if (segVal !== '') {
            any = true;
            var all = segVal === NONE;
            var gone = !all && FeinwerkDashboardSegment.isDeletedSegment(segVal);
            $bar.append(makeChip(
                'is-segment' + (all ? ' is-all' : '') + (gone ? ' is-deleted' : ''), gone ? 'icon-warning' : 'icon-segment',
                all ? _pk_translate('FeinwerkDashboardSegment_NoSegment') : FeinwerkDashboardSegment.segmentName(segVal),
                _pk_translate(all ? 'FeinwerkDashboardSegment_InheritDefault' : 'FeinwerkDashboardSegment_RemoveSegment'),
                // back to the dashboard default, like the x of a time range
                removal(function () { return FeinwerkDashboardSegment.saveWidget(instanceId, ''); }, 'is-segment', 'dashboardSegmentButton')
            ));
        }

        // comparison chip: the segment the widget is compared with
        var cmpVal = FeinwerkDashboardSegment.currentComparison(instanceId);
        if (cmpVal !== '') {
            any = true;
            var cmpGone = cmpVal !== NONE && FeinwerkDashboardSegment.isDeletedSegment(cmpVal);
            var cmpName = FeinwerkDashboardSegment.comparisonName(instanceId);
            var cmpRests = FeinwerkDashboardSegment.comparisonRests(instanceId);
            $bar.append(makeChip(
                'is-compare' + (cmpGone ? ' is-deleted' : '') + (cmpRests ? ' is-resting' : ''), cmpGone ? 'icon-warning' : COMPARE,
                _pk_translate('FeinwerkDashboardSegment_VersusSegment', [cmpName]),
                _pk_translate('FeinwerkDashboardSegment_EndComparison'),
                removal(function () { return FeinwerkDashboardSegment.saveWidgetComparison(instanceId, ''); }, 'is-compare', 'dashboardSegmentButton'),
                _pk_translate('FeinwerkDashboardSegment_ComparedWith', [cmpName])
                    + (cmpRests ? '\n' + _pk_translate('FeinwerkDashboardSegment_NotComparedNow') : '')
            ));
        }

        // period chip
        var shownPeriod = FeinwerkDashboardSegment.periodShown(instanceId);
        if (shownPeriod) {
            any = true;
            $bar.append(makeChip(
                'is-period', 'icon-calendar',
                shownPeriod.label,
                _pk_translate('FeinwerkDashboardSegment_RemovePeriod'),
                removal(function () { return FeinwerkDashboardSegment.saveWidgetPeriod(instanceId, ''); }, 'is-period', 'dashboardPeriodButton'),
                shownPeriod.dates ? shownPeriod.label + '\n' + shownPeriod.dates : shownPeriod.label
            ));
        }

        if (any) { $bar.show(); } else { $bar.hide(); }
        if (focusedKind) {
            var $x = $bar.find('.dashboardSegmentChip.' + focusedKind + ' .dashboardSegmentRemove').first();
            if ($x.length && typeof $x[0].focus === 'function') { $x[0].focus(); }
        }
    }

    // ---- widget decoration ------------------------------------------------------------------

    // Widgets that fetch/refresh their data CLIENT-SIDE and read the segment/period directly from
    // the GLOBAL state (MatomoUrl) — sparklines, evolution graphs, the Live! widget, the visitor
    // map, and the containers that bundle them ("Visits Overview (with graph)", "Goals Overview")
    // — cannot honour a per-widget override (an additive plugin can't change global state for one
    // widget only). We hide the pickers there so the override isn't offered where it has no effect.
    //
    // Classify from the widget's PARAMETERS / uniqueId, which are known synchronously at
    // widget:create time — rendered DOM markers (.sparklineImg, vue-entry, ...) only appear after
    // the Vue content mounts, often too late for the initial decoration to skip the widget.
    function isUnsupportedWidget(widget) {
        var p = widget.widgetParameters || {};
        var module = (p.module || '') + '';
        var action = (p.action || '') + '';
        var view = ((p.viewDataTable || '') + '').toLowerCase();
        var uid = (widget.uniqueId || '') + '';

        // Live! and the visitor map refresh themselves client-side from the global segment.
        if (module === 'Live' || module === 'UserCountryMap') { return true; }
        if (uid.indexOf('widgetLive') === 0 || uid.indexOf('widgetUserCountryMap') === 0) { return true; }
        // Sparkline views and evolution graphs render their own data from global state.
        if (view.indexOf('sparkline') !== -1 || view.indexOf('graph') !== -1) { return true; }
        // Container widgets bundle sparklines/graphs -> an override would apply only partially.
        if (action === 'renderWidgetContainer' || /Overview|WithGraph/i.test(uid)) { return true; }

        // Fallback: rendered markers, for anything not classified by the parameters above.
        var $el = widget.element;
        if ($el.find('.sparklineImg, .visitsLiveFooter, .live-widget-loading').length) { return true; }
        if ($el.find('[vue-entry^="Live."]').length) { return true; }
        // Everything else needs a report the server rendered from this widget's own request (Matomo's report table,
        // `.dataTable[data-report]`, in the content when widget:create fires). Widgets of other plugins that load their
        // data in the browser (Feinwerk Live Dashboard, for example) have none and follow the dashboard's segment.
        return !$el.find('.dataTable[data-report]').length;
    }

    // The buttons and the bar for a widget: a supported report, or any widget that already has an override of its own,
    // so that override stays visible and can be removed (for example when its request failed and showed no report).
    FeinwerkDashboardSegment.offersOverrides = function (widget) {
        var entry = this.entryFor(instanceIdOf(widget));
        if (entry && (entry.segment || entry.period || entry.compare)) { return true; }
        return !isUnsupportedWidget(widget);
    };

    // A button of the widget header: a real button (keyboard, screen readers) with its name, like Matomo's own controls
    // next to it, and the state of the menu it opens.
    function widgetButton(cls, iconClass, labelKey) {
        var label = _pk_translate(labelKey);
        return window.$('<button type="button" class="button"></button>')
            .addClass(cls)
            .attr('title', label)
            .attr('aria-label', label)
            .attr('aria-haspopup', 'listbox')
            .attr('aria-expanded', 'false')
            .append(window.$('<span aria-hidden="true"></span>').addClass(iconClass));
    }

    // Insert the per-widget segment/period buttons into the widget header.
    //   - Matomo 5.14+ renders the header as a Vue ReportHeader; its widget-control cluster
    //     (`.reportHeader__widgetControls`) is our host. It mounts a tick AFTER widget:create, so we
    //     retry briefly until it (or the legacy toolbar) exists.
    //   - Matomo <= 5.13 uses the legacy `.widgetTop .buttons` toolbar.
    function injectWidgetButtons(widget, $top, attempt) {
        if (isReadOnlyDashboard()) { return; }        // subscribed dashboards: no editing
        if ($top.find('.dashboardSegmentButton').length) { return; } // already decorated

        // Matomo 5.14+: the native widget-control cluster (hover-revealed icon stack, top-right).
        // We inject INTO it so our buttons sit with the native controls (no overlap, no shifted
        // title). Matomo <= 5.13: the legacy `.widgetTop .buttons` toolbar.
        var $controls = $top.find('.reportHeader__widgetControls').first(); // Matomo 5.14+
        var $legacy = $controls.length ? window.$() : $top.find('.buttons').first(); // <= 5.13
        if (!$controls.length && !$legacy.length) {
            // Header (Vue or legacy) not in the DOM yet — retry for ~2s, then give up.
            if ((attempt || 0) < 20) {
                window.setTimeout(function () { injectWidgetButtons(widget, $top, (attempt || 0) + 1); }, 100);
            }
            return;
        }

        var $segBtn = widgetButton('dashboardSegmentButton', 'icon-segment', 'FeinwerkDashboardSegment_PickSegment');
        $segBtn.on('click', function (e) {
            e.stopPropagation();
            openSegmentMenu($segBtn, FeinwerkDashboardSegment.currentWidgetValue(instanceIdOf(widget)), function (value, created) {
                var id = ensureInstanceId(widget);
                FeinwerkDashboardSegment.saveWidget(id, value).then(function (saved) {
                    if (!saved) { return; }
                    refreshBar(widget.element);
                    reloadWidgetEl(widget.element);
                    if (created) { notify(createdNote(created, 'FeinwerkDashboardSegment_NewSegmentForWidget', value), created.later ? 'info' : 'success'); }
                });
            }, null, null, {
                newFor: function () { return ensureInstanceId(widget); },
                nameInherited: true,
                compare: function () { openCompareMenu($segBtn, widget); },
                comparedNow: FeinwerkDashboardSegment.comparedNow(instanceIdOf(widget)),
                comparable: function (segments, starterRows) {
                    return starterRows.length > 0 || FeinwerkDashboardSegment.compareItems(instanceIdOf(widget), segments).length > 1;
                },
                copy: function () { openCopyMenu($segBtn, widget); },
                copyWith: function (value, created) { addCopy(widget, { segment: value }, created); }
            });
        });

        var $perBtn = widgetButton('dashboardPeriodButton', 'icon-calendar', 'FeinwerkDashboardSegment_PickPeriod');
        $perBtn.on('click', function (e) {
            e.stopPropagation();
            var instanceId = instanceIdOf(widget);
            openPeriodMenu($perBtn, FeinwerkDashboardSegment.currentPeriodKey(instanceId), function (key) {
                if (key === OWN_PERIOD) { return; } // the widget's own time range stays
                var id = ensureInstanceId(widget);
                FeinwerkDashboardSegment.saveWidgetPeriod(id, key).then(function (saved) {
                    if (saved) { refreshBar(widget.element); reloadWidgetEl(widget.element); }
                });
            }, widget);
        });

        // The two filters come first, Matomo's window controls (refresh, minimise, maximise, close) after them, so close
        // stays last. Inside the hover-revealed cluster of Matomo 5.14 and 6; the legacy toolbar of
        // 5.13 and older floats its buttons to the right, so there the last ones in the markup show first.
        if ($controls.length) {
            $controls.prepend($perBtn).prepend($segBtn);
        } else {
            $legacy.append($perBtn).append($segBtn);
        }
    }

    // Matomo's widget object of an element on the dashboard (what widget:create hands over), null without one.
    function widgetObjectOf(el) {
        try {
            var widget = window.$(el).dashboardWidget('instance');
            return widget && widget.element && widget.uniqueId ? widget : null;
        } catch (e) {
            return null;
        }
    }

    FeinwerkDashboardSegment.decorateWidget = function (widget) {
        // an exported dashboard (Matomo's widgetize export) names no dashboard: nothing could be read or saved there
        if (currentDashboardId() === null) { return; }
        var $top = widget.element.find('.widgetTop').first();
        if (!$top.length) { return; }
        if (!FeinwerkDashboardSegment.offersOverrides(widget)) { return; }

        widget.element.attr('data-ds-segid', instanceIdOf(widget));

        // "current overrides" bar — shown on read-only (subscribed) dashboards too, so the applied
        // segment/period stays visible there even though it can't be edited.
        if (!$top.next('.dashboardSegmentBar').length) {
            $top.after('<div class="dashboardSegmentBar" style="display:none"></div>');
        }

        // pickers only when editable (not on subscribed/linked dashboards)
        injectWidgetButtons(widget, $top, 0);

        refreshBar(widget.element);

        // Vue widgets (sparklines, Live!, ...) mount their content AFTER widget:create, so the
        // early isUnsupportedWidget() check above can miss them and decorate anyway. Re-check once
        // they've had time to render and strip our decoration if it turns out unsupported.
        var $w = widget.element;
        window.setTimeout(function () {
            if (!FeinwerkDashboardSegment.offersOverrides(widget)) {
                $w.find('.dashboardSegmentButton, .dashboardPeriodButton, .dashboardSegmentBar').remove();
            }
        }, 400);
    };

    // ---- dashboard default segment control --------------------------------------------------

    FeinwerkDashboardSegment.defaultLabel = function () {
        var a = this.settings.defaultAction;
        if (!a) { return _pk_translate('FeinwerkDashboardSegment_NoDashboardDefaultShort'); }
        if (a.action === 'remove') { return _pk_translate('FeinwerkDashboardSegment_NoSegment'); }
        return this.segmentName(a.segment);
    };

    // ---- room in Matomo's top bar ------------------------------------------------------------
    // As in Feinwerk Dashboard Sharing, the label "Default segment:" gives way when the bar would need another row:
    // first to a short "Default:", then (after Dashboard Sharing's labels) to the word "Default" alone. The name stands in
    // Matomo's segment selector next to it then; where that one shows another segment, the name is cut short first and
    // goes only where that saves no row. The word alone also stands for "No default segment", in normal weight.
    // The full label and name stay for screen readers (visually hidden) and in the tooltip.
    // javascripts/fwtopbar.js (shared with Dashboard Sharing) decides for both plugins together.
    function scheduleFit() {
        if (window.fwTopBar && typeof window.fwTopBar.schedule === 'function') { window.fwTopBar.schedule(); }
    }

    // The default was changed in the menu. It reaches the widgets only through the segment at the top: where that changes,
    // Matomo loads every widget again; where it stays, no widget's data changes. "No default (segment chosen at the
    // top)" keeps a segment the user has picked at the top.
    FeinwerkDashboardSegment.defaultChanged = function (value) {
        if (value === '' && pickedOnDashboard) { keepSegmentAtTop(); }
        this.syncGlobalSegmentForDashboard();
        // Matomo's segment selector knows the segments of the last page load only and would call one created since then
        // "Custom segment" at the top; after a save in Matomo's own editor the page loads again too
        if (createdHere[value]) { window.location.reload(); }
    };

    var renderDefaultControl = null; // writes the current default into the button shown last

    // The dashboard default segment as a button in Matomo's bar at the top (website, date, segment, Manage Dashboard),
    // in Matomo's own top-control markup: "[icon] Default segment: <name>". The slot comes from
    // Template.nextToCalendar; where the bar is missing the button goes above the widgets.
    FeinwerkDashboardSegment.injectDefaultControl = function () {
        var self = this;
        var $area = window.$('#dashboardWidgetsArea');
        if (!$area.length || window.$('#dashboardSegmentDefault').length || currentDashboardId() === null) { return; }
        // a subscribed (read-only) copy gets no button, also when its read-only state arrived before this call
        if (isReadOnlyDashboard()) { return; }

        var $ctrl = window.$('<div id="dashboardSegmentDefault" class="dashboardSegmentDefault piwikSelector borderedControl piwikTopControl"></div>');
        // tabindex 4 like Matomo's own top controls (website, date, segment, Manage Dashboard), so Tab reaches it among
        // them and not only after the whole menu (tabindex 5)
        var $value = window.$('<a href="javascript:;" role="button" tabindex="4" class="title dashboardSegmentDefaultValue"></a>')
            .attr('aria-haspopup', 'listbox')
            .attr('aria-expanded', 'false');
        var $icon = window.$('<span class="icon icon-fixed dashboardSegmentDefaultIcon" aria-hidden="true">' + PIN + '</span>');
        $value.append($icon);
        // label and name in one text part, so they sit a normal space apart (the bar spaces only the icon)
        var $name = window.$('<span class="dashboardSegmentDefaultName"></span>');
        // the colon is in the translations (French puts a space before it); the short label ("Default:") shows where the
        // full one would cost the top bar a row; screen readers read the full one, and the short one while it shows,
        // so a voice command with the visible word reaches the button
        var $label = window.$('<span class="dashboardSegmentDefaultLabel"></span>')
            .append(window.$('<span class="dsLabelFull"></span>').text(_pk_translate('FeinwerkDashboardSegment_DashboardSegmentButton') + ' '))
            .append(window.$('<span class="dsLabelShort"></span>').text(_pk_translate('FeinwerkDashboardSegment_DashboardSegmentButtonShort') + ' '))
            // the short label without its colon (French has a space before it), alone in the smallest form
            .append(window.$('<span class="dsLabelBare" aria-hidden="true"></span>')
                .text(String(_pk_translate('FeinwerkDashboardSegment_DashboardSegmentButtonShort')).replace(/[\s\u00a0]*:\s*$/, '')));
        $value.append(window.$('<span class="dashboardSegmentDefaultText"></span>')
            .append($label)
            .append($name));
        // what the button is for, read by screen readers after its name (its tooltip repeats the name for the mouse)
        $value.attr('aria-describedby', 'fwds-default-description');
        $ctrl.append(window.$('<span id="fwds-default-description" class="fwds-srOnly"></span>')
            .text(_pk_translate('FeinwerkDashboardSegment_DashboardSegmentTooltip')));
        $ctrl.append($value);
        var $slot = window.$('#fwds-topcontrol-slot');
        if ($slot.length) { $slot.append($ctrl); } else { $area.before($ctrl.addClass('dashboardSegmentDefault--inline')); }
        // the icon where Matomo's own controls next to it have theirs: after the text on older Matomo 5 versions. Their
        // date selector's icon is measured where it shows (Matomo 6 floats it too, inside a flex row, where it stays first).
        try {
            var ref = document.querySelector('.periodSelector .title .icon');
            var refTitle = ref && ref.parentElement;
            if (ref && refTitle && ref.getBoundingClientRect) {
                var iconBox = ref.getBoundingClientRect();
                var titleBox = refTitle.getBoundingClientRect();
                if (iconBox.width > 0 && iconBox.left > titleBox.left + titleBox.width / 2) {
                    $ctrl.addClass('dashboardSegmentDefault--iconAfter');
                }
            }
        } catch (e) {
            // the icon stays first
        }
        if ($slot.length && $ctrl[0] && window.fwTopBar && typeof window.fwTopBar.register === 'function') {
            // the short label (order 10); Feinwerk Dashboard Sharing's labels (20); the word
            // "Default" alone (30), and that also where the top shows another segment (40)
            window.fwTopBar.register({
                el: $ctrl[0],
                order: 10,
                set: function (on) { $ctrl.toggleClass('dashboardSegmentDefault--short', !!on); }
            });
            if ($label[0]) {
                window.fwTopBar.register({
                    el: $label[0],
                    order: 30,
                    set: function (on) { $ctrl.toggleClass('dashboardSegmentDefault--compact', !!on); }
                });
            }
            if ($value[0]) {
                window.fwTopBar.register({
                    el: $value[0],
                    order: 40,
                    set: function (on) { $ctrl.toggleClass('dashboardSegmentDefault--bare', !!on); }
                });
            }
        }

        function render() {
            var label = self.defaultLabel();
            $name.text(label);
            // the full name first (a long one is cut with an ellipsis), then what the button is for
            $value.attr('title', _pk_translate('FeinwerkDashboardSegment_DashboardSegmentButton') + ' ' + label + '\n'
                + _pk_translate('FeinwerkDashboardSegment_DashboardSegmentTooltip'));
            $ctrl.toggleClass('dashboardSegmentDefault--set', !!self.settings.defaultAction);
            // a default segment deleted in Matomo: the symbol says so where the name is cut short or hidden
            var gone = !!(self.settings.defaultAction && self.settings.defaultAction.action === 'set'
                && self.isDeletedSegment(self.settings.defaultAction.segment));
            $icon.toggleClass('icon-warning', gone);
            $ctrl.toggleClass('dashboardSegmentDefault--atTop', defaultIsAtTop());
            scheduleFit();
        }

        // a link with the role of a button also opens with the space bar
        $value.on('keydown', function (e) {
            if (e.key === ' ') { e.preventDefault(); $value.trigger('click'); }
        });
        $value.on('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            openSegmentMenu($value, self.currentDefaultValue(), function (value, created) {
                self.saveDefault(value).then(function (saved) {
                    if (!saved) { return; }
                    render();
                    if (created) { keepNotice(createdNote(created, 'FeinwerkDashboardSegment_NewSegmentIsDefault', value), created.later ? 'info' : 'success'); }
                    self.defaultChanged(value);
                });
            }, 'FeinwerkDashboardSegment_NoDashboardDefault', _pk_translate('FeinwerkDashboardSegment_DashboardDefaultSegment'), {
                newFor: function () { return 'default'; },
                note: self.defaultMenuNote(),
                sources: self.sources,
                takeOver: function (source) { self.takeOverFrom(source); },
                atTop: pageSegment(),
                backToDefault: self.settings.defaultAction && !defaultIsAtTop()
                    ? function () { self.syncGlobalSegmentForDashboard(); }
                    : null
            });
        });

        renderDefaultControl = render;
        self.loadSegments(function () { render(); });
    };

    window.FeinwerkDashboardSegment = FeinwerkDashboardSegment;

    // ---- read-only marker published by the Sharing plugin -----------------------------------

    // Subscribed (synced) dashboards are read-only. The Sharing plugin publishes that as the
    // `fwsh-readonly` class on #dashboardWidgetsArea and window.FeinwerkDashboardSharing.readOnly.
    function isReadOnlyDashboard() {
        return !!(window.FeinwerkDashboardSharing && window.FeinwerkDashboardSharing.readOnly)
            || window.$('#dashboardWidgetsArea').hasClass('fwsh-readonly');
    }
    FeinwerkDashboardSegment.isReadOnlyDashboard = isReadOnlyDashboard;

    // On a normal dashboard: (re)inject controls + apply overrides. On a read-only dashboard:
    // just apply the synced overrides.
    function applyAfterFetch() {
        entryApplied = dashboardEntry;
        if (isReadOnlyDashboard()) {
            // Subscribed dashboards also drive the global segment from their synced default.
            settleAfterSettings(function () { FeinwerkDashboardSegment.applyToRendered(); });
            return;
        }
        // a segment just made with "New segment" goes to its widget or the default first
        FeinwerkDashboardSegment.applyNewSegmentNote(function () {
            FeinwerkDashboardSegment.loadSegments(function () {
                FeinwerkDashboardSegment.injectDefaultControl();
                if (renderDefaultControl) { renderDefaultControl(); } // one shown before these settings came
                window.$('[widgetId]').each(function () { refreshBar(window.$(this)); });
                showKeptNotice();
            });
            // Drive Matomo's global segment from the dashboard default so reactive widgets honour it.
            // If that navigates, it reloads every widget itself; only fall back to our per-widget reload
            // when we did NOT navigate.
            settleAfterSettings(function () { FeinwerkDashboardSegment.applyToRendered(); });
        });
    }

    var noticeContext = null; // enters the dashboard the address names, if that has not happened yet

    // Entry point for (re)entering a dashboard. `linked`: the address has brought a segment of its own.
    function enterDashboard(linked) {
        dashboardEntry++;
        segmentLeftAtTop = pageSegment();
        pickedOnDashboard = false;
        linkedEntry = linked && currentDashboardId() !== null;
        rememberTop();
        FeinwerkDashboardSegment.installWrapper();
        forgetSettingsKnown(); // the widgets of the dashboard just entered wait for its settings
        FeinwerkDashboardSegment.settings = { widgets: {}, defaultAction: null }; // not those of the one left
        FeinwerkDashboardSegment.sources = [];
        if (currentDashboardId() === null) {
            settingsRead++; // an answer still on its way belongs to the dashboard the user left
            FeinwerkDashboardSegment.restoreBaselineSegment(); // left all dashboards -> restore the user's segment
            return;
        }
        FeinwerkDashboardSegment.fetchSettings(applyAfterFetch);
    }

    window.$(function () {
        // Anonymous viewers (public dashboards) have nothing to load or save: every endpoint of this
        // plugin needs a signed-in user. Stay idle so the dashboard renders with its normal segment.
        if (!window.piwik || !window.piwik.userLogin || window.piwik.userLogin === 'anonymous') {
            return;
        }

        // Bind widget decoration FIRST so pickers are always added, independent of the fetch.
        // Also (idempotently) ensure the default control exists whenever widgets render.
        window.$(document).on('widget:create', function (e, widget) {
            if (!widget || !widget.uniqueId || currentDashboardId() === null) { return; }
            markDashboardRendered(); // layout and widget list are loaded once widgets are created
            if (!isReadOnlyDashboard()) {
                FeinwerkDashboardSegment.injectDefaultControl();
            }
            FeinwerkDashboardSegment.loadSegments(function () { FeinwerkDashboardSegment.decorateWidget(widget); });
        });

        // The Sharing plugin determines read-only asynchronously. The buttons come back only on a genuine read-only ->
        // editable transition (leaving a shared dashboard), not when a normal editable dashboard is simply opened.
        var wasReadOnly = false;
        FeinwerkDashboardSegment.onReadOnlyChange = function () {
            if (isReadOnlyDashboard()) {
                wasReadOnly = true;
                // hide editing controls that were already rendered; the chips stay (read-only)
                window.$('.dashboardSegmentButton, .dashboardPeriodButton').remove();
                window.$('#dashboardSegmentDefault').remove();
                renderDefaultControl = null;
                window.$('[widgetId]').each(function () { refreshBar(window.$(this)); });
                return;
            }
            if (!wasReadOnly) { return; }   // editable -> editable (normal open): nothing to do
            wasReadOnly = false;
            // Back to editable: the widgets already there get their buttons, those Matomo still loads get them with
            // widget:create. Nothing is loaded again for that (older Matomo 5 versions run a forced reload of the
            // dashboard more than once, and every widget showed twice).
            if (currentDashboardId() === null) { return; }
            FeinwerkDashboardSegment.loadSegments(function () {
                if (isReadOnlyDashboard()) { return; }
                FeinwerkDashboardSegment.injectDefaultControl();
                if (!dashboardRendered()) { return; } // the widgets on the page are still those of the copy
                window.$('[widgetId]').each(function () {
                    var widget = widgetObjectOf(this);
                    if (widget) { FeinwerkDashboardSegment.decorateWidget(widget); }
                });
            });
        };
        window.$(document).on('fwsh:readonlychange', function () { FeinwerkDashboardSegment.onReadOnlyChange(); });

        // The Sharing plugin re-synced a subscribed copy on the server (layout and per-widget overrides): the overrides
        // read for this page are stale, read them again. `redrawn` false: Sharing leaves the widgets on the page (the
        // layout stayed), so the widgets whose own settings changed load again here; otherwise Sharing draws the copy
        // again and its widgets load with the new settings.
        FeinwerkDashboardSegment.onSynced = function (idDashboard, redrawn) {
            var id = currentDashboardId();
            if (id === null || String(idDashboard) !== String(id)) { return; }
            var stays = redrawn === false;
            var before = JSON.parse(JSON.stringify(FeinwerkDashboardSegment.settings));
            if (!stays) { forgetRenderedDashboard(); } // the copy renders again; a global segment change waits for it
            FeinwerkDashboardSegment.fetchSettings(function () {
                var changed = JSON.stringify(FeinwerkDashboardSegment.settings) !== JSON.stringify(before);
                // Widgets created before the answer loaded with the old overrides, later ones use the new.
                var rendered = dashboardRendered();
                var reload = stays
                    ? function () { reloadWidgetsOf(changedWidgets(before, FeinwerkDashboardSegment.settings)); }
                    : function () { FeinwerkDashboardSegment.reloadAllWidgets(); };
                if (!settingsKnown()) {
                    // this read replaced the first one of the entry: widget loads still wait for it
                    settleAfterSettings(function () {
                        if (changed && rendered) { reload(); }
                    });
                } else if (!(!userPickedSegment() && FeinwerkDashboardSegment.syncGlobalSegmentForDashboard()) && changed && rendered) {
                    reload();
                }
                if (changed) {
                    FeinwerkDashboardSegment.loadSegments(function () {
                        window.$('[widgetId]').each(function () { refreshBar(window.$(this)); });
                    });
                }
            });
        };
        window.$(document).on('fwsh:synced', function (e, idDashboard, redrawn) { FeinwerkDashboardSegment.onSynced(idDashboard, redrawn); });

        FeinwerkDashboardSegment.loadDriveState(); // what this tab drove before a reload
        try { recentMenuLinks(); } catch (e) { /* notes older than two minutes go now */ }
        topBefore = topBeforeLoad();
        enterDashboard(addressBringsSegment());

        var lastContext = pageName();
        var lastDashboard = currentDashboardId();
        function onContextMaybeChanged() {
            if (pageName() === lastContext) {
                noticePick();
                rememberTop();
                return;
            }
            changeContext(addressBringsSegment());
        }
        function changeContext(linked) {
            if (lastDashboard !== null) { keepPickOnLeaving(); }
            lastContext = pageName();
            lastDashboard = currentDashboardId();
            closeActiveMenu(false); // a menu of the dashboard just left would save to the new one
            forgetRenderedDashboard(); // another dashboard (or site) is loading now
            segmentsFailed = false; // a list that failed is asked for once more, once for the whole dashboard
            window.$('#dashboardSegmentDefault').remove();
            renderDefaultControl = null;
            enterDashboard(linked);
        }
        noticeContext = onContextMaybeChanged;
        // Right at the window, as Matomo's MatomoUrl does, and after it: Matomo has read the new address then and has
        // aborted the requests of the page left. A jQuery handler would run before Matomo where another script bound
        // one earlier.
        function onHashChange(e) {
            // where Matomo has added the number already, only the event still has the link's address
            forgetTopForSegmentLink(String((e && e.newURL) || '').replace(/^[^#]*/, ''));
            onContextMaybeChanged();
            if (renderDefaultControl) { renderDefaultControl(); } // it shows whether the top has the default
        }
        if (typeof window.addEventListener === 'function') {
            window.addEventListener('hashchange', onHashChange);
        } else {
            window.$(window).on('hashchange', onHashChange);
        }
        if (typeof document.addEventListener === 'function') {
            ['mousedown', 'click', 'contextmenu'].forEach(function (name) { document.addEventListener(name, noticeMenu, true); });
        }
        if (window.piwik && window.piwik.on) {
            // A click on the entry of the dashboard already open: the address stays, Matomo loads the dashboard again,
            // and it opens with its default like any other entry. Matomo's shortcut for a refresh (the key R) does the
            // same without a click, and there everything stays as it is.
            window.piwik.on('loadPage', function (category, subcategory) {
                if (menuJustClicked() && currentDashboardId() !== null && category === 'Dashboard_Dashboard'
                    && String(subcategory) === String(currentDashboardId())) { changeContext(false); }
            });
            window.piwik.on('Dashboard.loadDashboard', onContextMaybeChanged);
            window.piwik.on('Dashboard.Dashboard.mounted', markDashboardRendered);
        }
    });
})();
