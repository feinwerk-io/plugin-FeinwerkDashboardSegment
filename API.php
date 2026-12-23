<?php

/**
 * Matomo - free/libre analytics platform
 *
 * @link    https://matomo.org
 * @license https://www.gnu.org/licenses/gpl-3.0.html GPL v3 or later
 */

namespace Piwik\Plugins\FeinwerkDashboardSegment;

use Piwik\Piwik;
use Piwik\Plugins\FeinwerkDashboardSegment\Dao\WidgetSettings;
use Piwik\Period\Factory as PeriodFactory;
use Piwik\Plugins\FeinwerkDashboardSegment\Exception\InvalidRequestException;

/**
 * FeinwerkDashboardSegment API: a segment, a comparison and a time range of its own for single dashboard widgets, and one
 * default segment per dashboard, stored per Matomo user, dashboard and website. Every method works on the calling user's own
 * dashboards only (view access to the website is required).
 *
 * Widgets are addressed by the plugin's instance id (`widgetUniqueId`): the value `dsSegId` that the plugin stores in
 * the widget's parameters in the dashboard layout (Dashboard.getDashboards), not Matomo's widget uniqueId, so the same
 * report can appear twice with different settings.
 *
 * @method static API getInstance()
 */
class API extends \Piwik\Plugin\API
{
    /** the periods a widget can be given; the date must suit the period (see assertPeriodAndDate) */
    private const PERIODS = array('day', 'week', 'month', 'year', 'range');

    /** The date that stands for the completed period before the current one. */
    private const COMPLETED = array('week' => 'lastWeek', 'month' => 'lastMonth', 'year' => 'lastYear');

    /** @var WidgetSettings */
    private $dao;

    public function __construct(?WidgetSettings $dao = null)
    {
        $this->dao = $dao ?: new WidgetSettings();
    }

    /**
     * Gives one dashboard widget a segment of its own, shows it without any segment, or lets it follow the dashboard again.
     *
     * Use it to filter a single report on a dashboard (for example "mobile visitors" next to the same report for all
     * visits). Only report tables honour it; graphs and real-time widgets follow the dashboard's segment.
     *
     * @param int $idDashboard the dashboard number of the calling user (iddashboard of Dashboard.getDashboards)
     * @param int $idSite the website (idsite, greater than 0)
     * @param string $widgetUniqueId the widget's instance id (`dsSegId` in its parameters in the dashboard layout); not
     *        empty, not only digits, at most 255 characters, not "__dashboard_default__" (reserved for the dashboard
     *        default)
     * @param string $segment a Matomo segment definition (for example "deviceType==smartphone", also URL-encoded as in a
     *        Matomo URL), "__none__" for no segment (all data, also when the dashboard has a default), or empty (the
     *        default, also when left out) to remove the widget's own setting so it follows the dashboard default again
     * @return void nothing; read the stored state with getWidgetSettings
     * @throws \Exception HTTP 400 when idDashboard or idSite is not positive or widgetUniqueId is empty, only digits, too
     *         long or reserved, 409 when the setting belongs to another user, and Matomo's access error when the caller
     *         is not signed in or has no view access to idSite
     */
    public function setWidgetSegment(int $idDashboard, int $idSite, string $widgetUniqueId, string $segment = ''): void
    {
        $login = $this->checkAndGetLogin($idSite);
        self::requireDashboardId($idDashboard);
        // Matomo 6 no longer trims request parameters; a value of only spaces clears like ''.
        $widgetUniqueId = $this->requireWidgetId($widgetUniqueId);
        $segment = self::normalizeSegment($segment);

        if ($segment === '') {
            $this->dao->clearSegment($login, $idDashboard, $idSite, $widgetUniqueId);
            return;
        }
        $this->dao->setSegment($login, $idDashboard, $idSite, $widgetUniqueId, $segment);
    }

    /**
     * Compares one dashboard widget with a second segment, row by row in the same table, or ends the comparison.
     *
     * Use it to see two groups of visitors in one report table (for example mobile visitors next to all visits): below
     * each row, Matomo lists the figures of the widget's own segment (or the dashboard's) and of the second segment. Only
     * report tables and bar charts honour it. The comparison of the widget replaces the segments compared at the top
     * of the page; time ranges compared there stay, unless the widget has a time range of its own.
     *
     * @param int $idDashboard the dashboard number of the calling user (iddashboard of Dashboard.getDashboards)
     * @param int $idSite the website (idsite, greater than 0)
     * @param string $widgetUniqueId the widget's instance id (`dsSegId` in its parameters in the dashboard layout); not
     *        empty, not only digits, at most 255 characters, not "__dashboard_default__"
     * @param string $segment the segment to compare with: a Matomo segment definition (for example
     *        "deviceType==smartphone", also URL-encoded as in a Matomo URL), "__none__" for all visits, or empty (the
     *        default, also when left out) to end the comparison. The same segment as the widget's own shows no comparison
     * @return void nothing; read the stored state with getWidgetSettings
     * @throws \Exception HTTP 400 when idDashboard or idSite is not positive or widgetUniqueId is empty, only digits, too
     *         long or reserved, 409 when the setting belongs to another user, Matomo's access error when the caller is not
     *         signed in or has no view access to idSite, and an error that names ./console core:update while the plugin's
     *         database update has not run
     */
    public function setWidgetComparison(int $idDashboard, int $idSite, string $widgetUniqueId, string $segment = ''): void
    {
        $login = $this->checkAndGetLogin($idSite);
        self::requireDashboardId($idDashboard);
        $widgetUniqueId = $this->requireWidgetId($widgetUniqueId);
        $segment = self::normalizeSegment($segment);

        if ($segment === '') {
            $this->dao->clearCompareSegment($login, $idDashboard, $idSite, $widgetUniqueId);
            return;
        }
        $this->dao->setCompareSegment($login, $idDashboard, $idSite, $widgetUniqueId, $segment);
    }

    /**
     * Gives one dashboard widget a time range of its own, or lets it follow the dashboard's date and period again.
     *
     * Use it to show a single report for a fixed time range (for example the last 30 days or last month) while the rest of
     * the dashboard follows the date chosen at the top. Relative dates count from today in the website's time zone.
     *
     * @param int $idDashboard the dashboard number of the calling user (iddashboard of Dashboard.getDashboards)
     * @param int $idSite the website (idsite, greater than 0)
     * @param string $widgetUniqueId the widget's instance id (`dsSegId` in its parameters in the dashboard layout); not
     *        empty, not only digits, at most 255 characters, not "__dashboard_default__"
     * @param string $period one of "day", "week", "month", "year" (if this Matomo offers it), "range", or empty (the
     *        default, also when left out) to remove the widget's own time range
     * @param string $date for day, week, month and year: "today", "yesterday" or YYYY-MM-DD, and for the completed calendar
     *        week, month or year before the current one "lastWeek" (week), "lastMonth" (month), "lastYear" (year); for range: "lastN",
     *        "previousN" (N days, for example "last30") or "YYYY-MM-DD,YYYY-MM-DD" (start not after end); a date Matomo
     *        can show (not before 1991-08-06); default empty, ignored when period is empty
     * @return void nothing; read the stored state with getWidgetSettings
     * @throws \Exception HTTP 400 when period or date is not one of the allowed forms or Matomo cannot show it,
     *         idDashboard or idSite is not positive, or widgetUniqueId is empty, only digits, too long or reserved, 409
     *         when the setting belongs to another user, and Matomo's access error when the caller is not signed in or
     *         has no view access to idSite
     */
    public function setWidgetPeriod(int $idDashboard, int $idSite, string $widgetUniqueId, string $period = '', string $date = ''): void
    {
        $login = $this->checkAndGetLogin($idSite);
        self::requireDashboardId($idDashboard);
        $widgetUniqueId = $this->requireWidgetId($widgetUniqueId);
        $period = trim($period);
        $date = trim($date);

        if ($period === '') {
            $this->dao->clearPeriod($login, $idDashboard, $idSite, $widgetUniqueId);
            return;
        }
        $this->assertPeriodAndDate($period, $date);
        $this->dao->setPeriod($login, $idDashboard, $idSite, $widgetUniqueId, $period, $date);
    }

    /**
     * Sets the segment a dashboard opens with for one website, or removes it.
     *
     * Use it to filter a whole dashboard (also its graphs, sparklines and real-time widgets): while the dashboard is open
     * the segment becomes Matomo's segment at the top, and widgets without a segment of their own follow it.
     *
     * @param int $idDashboard the dashboard number of the calling user (iddashboard of Dashboard.getDashboards)
     * @param int $idSite the website (idsite, greater than 0)
     * @param string $segment a Matomo segment definition (for example "deviceType==smartphone", also URL-encoded as in a
     *        Matomo URL), "__none__" to open the dashboard without any segment (all data), or empty (the default, also
     *        when left out) to remove the default (the dashboard keeps the segment chosen at the top)
     * @return void nothing; read the stored state with getWidgetSettings
     * @throws \Exception HTTP 400 when idDashboard or idSite is not positive, 409 when the setting belongs to another
     *         user, and Matomo's access error when the caller is not signed in or has no view access to idSite
     */
    public function setDashboardDefaultSegment(int $idDashboard, int $idSite, string $segment = ''): void
    {
        $login = $this->checkAndGetLogin($idSite);
        self::requireDashboardId($idDashboard);
        $segment = self::normalizeSegment($segment);

        if ($segment === '') {
            $this->dao->clearSegment($login, $idDashboard, $idSite, SegmentResolver::DEFAULT_WIDGET_ID);
            return;
        }
        $this->dao->setSegment($login, $idDashboard, $idSite, SegmentResolver::DEFAULT_WIDGET_ID, $segment);
    }

    /**
     * Returns the stored settings of one dashboard for one website: its default segment and each widget's own settings.
     *
     * Use it before changing settings, or to explain what a dashboard shows. Widgets without settings of their own are
     * not listed; they follow the default segment and the dashboard's date and period.
     *
     * @param int $idDashboard the dashboard number of the calling user (iddashboard of Dashboard.getDashboards)
     * @param int $idSite the website (idsite, greater than 0)
     * @return array{default: ?string, widgets: array<string,array{segment:?string,period:?string,date:?string,compareSegment:?string}>}
     *         `default`: the dashboard's default segment (a definition, "__none__" for all data) or null when none is set;
     *         `widgets`: keyed by widget instance id, each with `segment` (a definition, "__none__" for all data, or null
     *         when it follows the default), `period` and `date` (as accepted by setWidgetPeriod, or null when it follows
     *         the dashboard) and `compareSegment` (the segment it is compared with, "__none__" for all visits, or null
     *         when it has no comparison); an empty list in JSON when no widget has settings of its own
     * @throws \Exception HTTP 400 when idDashboard or idSite is not positive, and Matomo's access error when the caller
     *         is not signed in or has no view access to idSite
     */
    public function getWidgetSettings(int $idDashboard, int $idSite): array
    {
        $login = $this->checkAndGetLogin($idSite);
        self::requireDashboardId($idDashboard);

        $all = $this->dao->getAllForDashboard($login, $idDashboard, $idSite);

        $default = null;
        if (array_key_exists(SegmentResolver::DEFAULT_WIDGET_ID, $all)) {
            $default = $all[SegmentResolver::DEFAULT_WIDGET_ID]['segment'];
            unset($all[SegmentResolver::DEFAULT_WIDGET_ID]);
        }

        return array('default' => $default, 'widgets' => $all);
    }

    /**
     * Lists the other websites the dashboard has settings for (a default segment, or widgets with a segment, a comparison
     * or a time range of their own).
     *
     * Use it to find a value for `fromIdSite` of copySettingsFromWebsite: a dashboard shows the same widgets for every
     * website, but its settings are stored per website.
     *
     * @param int $idDashboard the dashboard number of the calling user (iddashboard of Dashboard.getDashboards)
     * @param int $idSite the website the settings are wanted for (idsite, greater than 0); it is not in the list itself
     * @return array<int,array{idsite:int,name:string}> the websites the caller may view, by name; empty when there is none
     *         (through Matomo's HTTP API at most 100, as every list; filter_limit=-1 gives all)
     * @throws \Exception HTTP 400 when idDashboard or idSite is not positive, and Matomo's access error when the caller
     *         is not signed in or has no view access to idSite
     */
    public function getWebsitesWithSettings(int $idDashboard, int $idSite): array
    {
        $login = $this->checkAndGetLogin($idSite);
        self::requireDashboardId($idDashboard);

        return (new SettingsFromWebsite($this->dao))->websites($login, $idDashboard, $idSite);
    }

    /**
     * Copies the settings of one dashboard from one website to another that has none yet: the default segment and the
     * segments, comparisons and time ranges of its widgets.
     *
     * Use it to give a dashboard the same view for a second website. Segments that are not saved for the target website
     * are left out and named in the answer; a comparison stays behind together with the widget's own segment, the time
     * range of the widget is copied all the same. Settings that are there already are never replaced.
     *
     * @param int $idDashboard the dashboard number of the calling user (iddashboard of Dashboard.getDashboards)
     * @param int $idSite the website that gets the settings (idsite, greater than 0); the dashboard must not have any
     *        for it (see getWidgetSettings; remove them with an empty segment or period first)
     * @param int $fromIdSite the website to copy from (idsite, greater than 0, not idSite), one of getWebsitesWithSettings
     * @return array{widgets:int,default:bool,leftOut:array<int,array{segment:string,name:string}>} `widgets`: how many
     *         widgets got settings; `default`: whether the dashboard got a default segment; `leftOut`: the segments the
     *         target website does not have, each with its definition and its name (the definition again when it is not
     *         saved), empty when everything was copied
     * @throws \Exception HTTP 400 when idDashboard, idSite or fromIdSite is not positive, both websites are the same, the
     *         dashboard has no settings for fromIdSite or has some for idSite already, 409 when a setting belongs to
     *         another user, and Matomo's access error when the caller is not signed in or has no view access to both
     */
    public function copySettingsFromWebsite(int $idDashboard, int $idSite, int $fromIdSite): array
    {
        $login = $this->checkAndGetLogin($idSite);
        if ($fromIdSite <= 0) {
            throw new InvalidRequestException('Invalid fromIdSite: use one of getWebsitesWithSettings');
        }
        Piwik::checkUserHasViewAccess($fromIdSite);
        self::requireDashboardId($idDashboard);

        return (new SettingsFromWebsite($this->dao))->copy($login, $idDashboard, $idSite, $fromIdSite);
    }

    /**
     * A dashboard number the column can hold (INT UNSIGNED, from 1). MySQL would store another value cut to that range,
     * and the row could then never be read or cleared under the number given: HTTP 400.
     */
    private static function requireDashboardId(int $idDashboard): void
    {
        if ($idDashboard < 1 || $idDashboard > 4294967295) {
            throw new InvalidRequestException('Invalid idDashboard: use the number of one of your dashboards (1 or more)');
        }
    }

    /**
     * The trimmed widget instance id. Empty, only digits (a JSON answer would turn such keys into list positions), longer
     * than the column (255; MySQL would cut it, and the full id could then never clear its row) or the dashboard
     * default's reserved key answers HTTP 400.
     */
    private function requireWidgetId(string $widgetUniqueId): string
    {
        $widgetUniqueId = trim($widgetUniqueId);
        if ($widgetUniqueId === '') {
            throw new InvalidRequestException('widgetUniqueId must not be empty');
        }
        if (ctype_digit($widgetUniqueId)) {
            throw new InvalidRequestException('widgetUniqueId must not be only digits: use the instance id dsSegId of the widget');
        }
        if (mb_strlen($widgetUniqueId, 'UTF-8') > 255) {
            throw new InvalidRequestException('widgetUniqueId must have at most 255 characters');
        }
        if ($widgetUniqueId === SegmentResolver::DEFAULT_WIDGET_ID) {
            throw new InvalidRequestException('widgetUniqueId ' . SegmentResolver::DEFAULT_WIDGET_ID
                . ' is reserved: use setDashboardDefaultSegment for the dashboard default');
        }
        return $widgetUniqueId;
    }

    /**
     * The trimmed segment as Matomo stores and shows definitions ("deviceType==smartphone", values URL-encoded). Matomo
     * passes a `segment` parameter of a GET request on as it stands in the URL; a definition that arrives encoded as a
     * whole ("deviceType%3D%3Dsmartphone") is decoded once. Every definition has an operator (== != <= >= < > =@ !@ =^
     * =$), so one without "=", "<", ">" or "!@" but with %XX is such a whole-encoded one.
     */
    private static function normalizeSegment(string $segment): string
    {
        $segment = trim($segment);
        if ($segment !== '' && $segment !== SegmentResolver::NONE
            && strpbrk($segment, '=<>') === false && strpos($segment, '!@') === false
            && preg_match('/%[0-9A-Fa-f]{2}/', $segment)
        ) {
            $segment = trim(rawurldecode($segment));
        }
        return $segment;
    }

    /**
     * A period override must be one Matomo can show: day, week, month or year with a single date (today, yesterday or
     * YYYY-MM-DD), or range with lastN, previousN or "YYYY-MM-DD,YYYY-MM-DD". Anything else answers HTTP 400 instead of
     * being stored and breaking the widget later.
     */
    private function assertPeriodAndDate(string $period, string $date): void
    {
        if (!in_array($period, self::PERIODS, true)) {
            throw new InvalidRequestException('Invalid period: use day, week, month, year or range');
        }
        $single = '\\d{4}-\\d{2}-\\d{2}';
        $pattern = $period === 'range'
            ? '/^(?:(?:last|previous)[1-9]\\d{0,3}|' . $single . ',' . $single . ')$/'
            : '/^(?:today|yesterday|' . (isset(self::COMPLETED[$period]) ? self::COMPLETED[$period] . '|' : '') . $single . ')$/';
        $allowed = $period === 'range'
            ? 'use lastN, previousN (N days, for example last30) or YYYY-MM-DD,YYYY-MM-DD'
            : 'use today, yesterday' . (isset(self::COMPLETED[$period]) ? ', ' . self::COMPLETED[$period] : '') . ' or YYYY-MM-DD';
        if (!preg_match($pattern, $date)) {
            throw new InvalidRequestException('Invalid date for period ' . $period . ': ' . $allowed);
        }
        // calendar dates must exist, and a custom range must not end before it starts
        preg_match_all('/(\\d{4})-(\\d{2})-(\\d{2})/', $date, $days, PREG_SET_ORDER);
        foreach ($days as $day) {
            if (!checkdate((int) $day[2], (int) $day[3], (int) $day[1])) {
                throw new InvalidRequestException('Invalid date for period ' . $period . ': ' . $allowed);
            }
        }
        if (count($days) === 2 && strcmp($days[0][0], $days[1][0]) > 0) {
            throw new InvalidRequestException('The range ends before it starts');
        }
        $this->assertMatomoCanShow($period, $date);
    }

    /**
     * Matomo itself must accept the pair: a period this Matomo offers (enabled_periods_API) and a date it can show (not
     * before 1991-08-06). Its reason goes into the HTTP 400. Test seam: unit tests run without Matomo's config.
     */
    protected function assertMatomoCanShow(string $period, string $date): void
    {
        try {
            $built = PeriodFactory::build($period, $date);
            // a range reads its dates only when asked
            $built->getDateStart();
            $built->getDateEnd();
        } catch (\Throwable $e) {
            throw new InvalidRequestException('Matomo cannot show period ' . $period . ' with date ' . $date . ': '
                . $e->getMessage());
        }
    }

    /** Test seam: unit tests replace the access check, which needs Matomo's container. */
    protected function checkAndGetLogin(int $idSite): string
    {
        Piwik::checkUserIsNotAnonymous();
        // Reject idSite <= 0 explicitly: checkUserHasViewAccess(0) throws for normal users but passes
        // for superusers, who would then read/write overrides under the bucket idsite=0 that no real
        // dashboard load ever matches.
        if ($idSite <= 0) {
            throw new InvalidRequestException('Invalid idSite');
        }
        Piwik::checkUserHasViewAccess($idSite);
        return Piwik::getCurrentUserLogin();
    }
}
