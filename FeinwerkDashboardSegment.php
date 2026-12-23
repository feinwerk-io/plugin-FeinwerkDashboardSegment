<?php

/**
 * Matomo - free/libre analytics platform
 *
 * @link    https://matomo.org
 * @license https://www.gnu.org/licenses/gpl-3.0.html GPL v3 or later
 */

namespace Piwik\Plugins\FeinwerkDashboardSegment;

use Piwik\Common;
use Piwik\Db;
use Piwik\Log;
use Piwik\Piwik;
use Piwik\Plugin;
use Piwik\Plugins\UsersManager\Model as UsersModel;

class FeinwerkDashboardSegment extends Plugin
{
    public function registerEvents()
    {
        return array(
            'AssetManager.getJavaScriptFiles'        => 'getJsFiles',
            'AssetManager.getStylesheetFiles'        => 'getStylesheetFiles',
            'Translate.getClientSideTranslationKeys' => 'getClientSideTranslationKeys',
            'Db.getTablesInstalled'                  => 'getTablesInstalled',
            'UsersManager.deleteUser'                => 'deleteUser',
            'UsersManager.addUser.end'               => 'onUserCreated',
            'UsersManager.inviteUser.end'            => 'onUserCreated',
            'SitesManager.deleteSite.end'            => 'deleteSite',
            // after the other listeners: one of them may still refuse the change
            'SegmentEditor.update'                   => array('function' => 'onSegmentUpdate', 'after' => true),
            'PluginManager.pluginActivated'          => 'onPluginActivated',
            // after Matomo's own segment selector, which uses the same event
            'Template.nextToCalendar'                => array('function' => 'renderTopControlSlot', 'after' => true),
            'FeinwerkDashboardSharing.copyWidgetOverrides'   => 'onCopyWidgetOverrides',
            'FeinwerkDashboardSharing.deleteWidgetOverrides' => 'onDeleteWidgetOverrides',
            'API.Dashboard.removeDashboard.end'           => 'onDashboardRemoved',
            'API.Dashboard.createNewDashboardForUser.end' => 'onDashboardCreated',
            'API.Dashboard.copyDashboardToUser.end'       => 'onDashboardCopied',
        );
    }

    /**
     * A place in Matomo's bar at the top (website, date, segment, Manage Dashboard), right after the segment selector.
     * While an editable dashboard is shown, the script puts the dashboard default segment button into it; elsewhere it
     * stays empty (display: contents, so it takes no room). Where the bar is missing, the script puts the button above
     * the widgets instead.
     */
    public function renderTopControlSlot(&$out)
    {
        $out .= '<div id="fwds-topcontrol-slot" class="fwds-topControlSlot"></div>';
    }

    public function getJsFiles(&$jsFiles)
    {
        $jsFiles[] = 'plugins/FeinwerkDashboardSegment/javascripts/fwtopbar.js';
        $jsFiles[] = 'plugins/FeinwerkDashboardSegment/javascripts/dashboardSegment.js';
        $jsFiles[] = 'plugins/FeinwerkDashboardSegment/javascripts/connectorinstaller.js';
    }

    public function getStylesheetFiles(&$stylesheets)
    {
        $stylesheets[] = 'plugins/FeinwerkDashboardSegment/stylesheets/dashboardSegment.less';
        $stylesheets[] = 'plugins/FeinwerkDashboardSegment/stylesheets/connectorinstaller.css';
    }

    public function getClientSideTranslationKeys(&$keys)
    {
        $keys[] = 'FeinwerkDashboardSegment_PickSegment';
        $keys[] = 'FeinwerkDashboardSegment_InheritDefault';
        $keys[] = 'FeinwerkDashboardSegment_NoDashboardDefault';
        $keys[] = 'FeinwerkDashboardSegment_NoSegment';
        $keys[] = 'FeinwerkDashboardSegment_DashboardDefaultSegment';
        $keys[] = 'FeinwerkDashboardSegment_DashboardSegmentButton';
        $keys[] = 'FeinwerkDashboardSegment_NoDashboardDefaultShort';
        $keys[] = 'FeinwerkDashboardSegment_DashboardSegmentTooltip';
        $keys[] = 'FeinwerkDashboardSegment_TableSegmentHint';
        $keys[] = 'FeinwerkDashboardSegment_CustomSegment';
        $keys[] = 'FeinwerkDashboardSegment_RemoveSegment';
        $keys[] = 'FeinwerkDashboardSegment_PickPeriod';
        $keys[] = 'FeinwerkDashboardSegment_InheritPeriod';
        $keys[] = 'FeinwerkDashboardSegment_RemovePeriod';
        $keys[] = 'FeinwerkDashboardSegment_NoMatchingSegment';
        $keys[] = 'FeinwerkDashboardSegment_NoSavedSegments';
        $keys[] = 'FeinwerkDashboardSegment_SegmentsNotLoaded';
        $keys[] = 'FeinwerkDashboardSegment_ReadyMadeSegments';
        $keys[] = 'FeinwerkDashboardSegment_ReadyMadeSegmentsNote';
        $keys[] = 'FeinwerkDashboardSegment_NewSegmentLater';
        $keys[] = 'FeinwerkDashboardSegment_DeletedSegment';
        $keys[] = 'FeinwerkDashboardSegment_DashboardSegmentButtonShort';
        $keys[] = 'FeinwerkDashboardSegment_CompareWithSegment';
        $keys[] = 'FeinwerkDashboardSegment_SegmentToCompare';
        $keys[] = 'FeinwerkDashboardSegment_NoComparison';
        $keys[] = 'FeinwerkDashboardSegment_VersusSegment';
        $keys[] = 'FeinwerkDashboardSegment_ComparedWith';
        $keys[] = 'FeinwerkDashboardSegment_NewSegmentToCompare';
        $keys[] = 'FeinwerkDashboardSegment_EndComparison';
        $keys[] = 'FeinwerkDashboardSegment_ComparedNow';
        $keys[] = 'FeinwerkDashboardSegment_NotComparedNow';
        $keys[] = 'FeinwerkDashboardSegment_QuotedName';
        $keys[] = 'FeinwerkDashboardSegment_CopySettingsFrom';
        $keys[] = 'FeinwerkDashboardSegment_CopySettingsFromWebsite';
        $keys[] = 'FeinwerkDashboardSegment_SearchWebsites';
        $keys[] = 'FeinwerkDashboardSegment_NoMatchingWebsite';
        $keys[] = 'FeinwerkDashboardSegment_SettingsCopied';
        $keys[] = 'FeinwerkDashboardSegment_SettingsCopiedExcept';
        $keys[] = 'FeinwerkDashboardSegment_NoSettingsCopied';
        $keys[] = 'FeinwerkDashboardSegment_AddCopyWithSegment';
        $keys[] = 'FeinwerkDashboardSegment_CopyWithThisSegment';
        $keys[] = 'FeinwerkDashboardSegment_SegmentAtTop';
        $keys[] = 'FeinwerkDashboardSegment_BackToSegment';
        $keys[] = 'FeinwerkDashboardSegment_CopyAddedFollowing';
        $keys[] = 'FeinwerkDashboardSegment_PeriodLast90';
        $keys[] = 'FeinwerkDashboardSegment_PeriodLastWeek';
        $keys[] = 'FeinwerkDashboardSegment_PeriodLastMonth';
        $keys[] = 'FeinwerkDashboardSegment_PeriodLastYear';
        $keys[] = 'FeinwerkDashboardSegment_AddCopyWithPeriod';
        $keys[] = 'FeinwerkDashboardSegment_CopyWithThisPeriod';
        $keys[] = 'FeinwerkDashboardSegment_PeriodForCopy';
        $keys[] = 'FeinwerkDashboardSegment_CopyAddedPeriod';
        $keys[] = 'FeinwerkDashboardSegment_CopyAddedFollowingPeriod';
        $keys[] = 'SegmentEditor_DefaultAllVisits';
        $keys[] = 'FeinwerkDashboardSegment_SegmentForCopy';
        $keys[] = 'FeinwerkDashboardSegment_NewSegmentForWidget';
        $keys[] = 'FeinwerkDashboardSegment_NewSegmentIsDefault';
        $keys[] = 'FeinwerkDashboardSegment_CopyAdded';
        $keys[] = 'General_DateRangeFromTo';
        $keys[] = 'FeinwerkDashboardSegment_PeriodToday';
        $keys[] = 'FeinwerkDashboardSegment_PeriodYesterday';
        $keys[] = 'FeinwerkDashboardSegment_PeriodLast7';
        $keys[] = 'FeinwerkDashboardSegment_PeriodLast30';
        $keys[] = 'FeinwerkDashboardSegment_PeriodWeek';
        $keys[] = 'FeinwerkDashboardSegment_PeriodMonth';
        $keys[] = 'FeinwerkDashboardSegment_PeriodYear';
        $keys[] = 'FeinwerkDashboardSegment_SaveError';
        $keys[] = 'FeinwerkDashboardSegment_SavedReloadHint';
        $keys[] = 'FeinwerkDashboardSegment_NewSegment';
        $keys[] = 'FeinwerkDashboardSegment_SearchSegments';
    }

    public function getTablesInstalled(&$allTablesInstalled)
    {
        $allTablesInstalled[] = Common::prefixTable('dashboard_widget_settings');
    }

    public function install()
    {
        (new Dao\WidgetSettings())->install();
    }

    public function onPluginActivated($pluginName)
    {
        if ($pluginName === $this->getPluginName()) {
            (new PredecessorTakeover())->retirePredecessor();
        }
    }

    /**
     * The shared_dashboard* tables are owned by the FeinwerkDashboardSharing plugin and are
     * deliberately left in place here.
     */
    public function uninstall()
    {
        (new Dao\WidgetSettings())->uninstall();
    }

    /**
     * The overrides stored under a login, when its user is deleted (and when a new user of that login is created). The
     * event may carry the login in another case than the stored one, and the table may match another user's login as
     * well: delete the rows stored exactly under this login, or under a login that resolves to no Matomo user (anymore)
     * or to this user; rows of a login that resolves to another existing user stay.
     */
    public function deleteUser($userLogin)
    {
        $this->quietly('delete the settings of user ' . $userLogin, function () use ($userLogin) {
            $userLogin = (string) $userLogin;
            $dao = $this->getWidgetSettingsDao();
            foreach ($dao->storedLoginsMatching($userLogin) as $stored) {
                if ($stored === $userLogin) {
                    $dao->deleteAllForUser($stored);
                    continue;
                }
                // another spelling the table matches: its rows go only if it is no user (anymore) or the deleted user
                $canonical = $this->canonicalLogin($stored);
                if ($canonical === '' || $canonical === $userLogin) {
                    $dao->deleteAllForUser($stored);
                }
            }
        });
    }

    /**
     * A new user (added or invited) starts without settings: rows left under the login, by a user deleted while this
     * plugin was not active, would otherwise reach the new user's dashboards.
     */
    public function onUserCreated($userLogin)
    {
        $this->deleteUser($userLogin);
    }

    /**
     * Runs a cleanup in one of Matomo's own actions (deleting a user or a website, a dashboard action). A failure is
     * logged and never turns that action into an error.
     */
    private function quietly(string $what, callable $cleanup): void
    {
        try {
            $cleanup();
        } catch (\Throwable $e) {
            try {
                Log::warning('FeinwerkDashboardSegment: could not ' . $what . ': ' . $e->getMessage());
            } catch (\Throwable $logFailed) {
                // not even the log works: the action itself still goes on
            }
        }
    }

    /**
     * Posted by FeinwerkDashboardSharing when a subscriber's dashboard is (re-)synced: replace the
     * target's widget overrides with a copy of the source's.
     */
    public function onCopyWidgetOverrides($fromLogin, $fromIdDashboard, $toLogin, $toIdDashboard)
    {
        $fromLogin = $this->resolveLogin($fromLogin);
        $toLogin = $this->resolveLogin($toLogin);
        $dao = $this->getWidgetSettingsDao();
        // Dashboard Sharing syncs a copy on every visit: an unchanged copy costs two reads, no write
        if ($dao->sameOverrides($fromLogin, $fromIdDashboard, $toLogin, $toIdDashboard)) {
            return;
        }
        $dao->replaceForDashboard($fromLogin, $fromIdDashboard, $toLogin, $toIdDashboard); // re-sync
    }

    /** Posted by FeinwerkDashboardSharing when a linked dashboard goes away. */
    public function onDeleteWidgetOverrides($login, $idDashboard)
    {
        $this->getWidgetSettingsDao()->deleteForDashboard($this->resolveLogin($login), $idDashboard);
    }

    /** Matomo's "Remove dashboard": the dashboard's overrides go with it. */
    public function onDashboardRemoved(&$returnedValue, $extraInfo)
    {
        $parameters = isset($extraInfo['parameters']) ? $extraInfo['parameters'] : array();
        $login = !empty($parameters['login']) ? $this->resolveLogin($parameters['login']) : $this->getCurrentLogin();
        $this->deleteOverridesOf($login, isset($parameters['idDashboard']) ? $parameters['idDashboard'] : 0);
    }

    /**
     * Matomo gives a new dashboard the highest free id of its user, so overrides left under that id
     * (a dashboard removed while this plugin was inactive, or before it removed them) would reach it.
     */
    public function onDashboardCreated(&$returnedValue, $extraInfo)
    {
        $parameters = isset($extraInfo['parameters']) ? $extraInfo['parameters'] : array();
        $this->deleteOverridesOf(isset($parameters['login']) ? $this->resolveLogin($parameters['login']) : '', $returnedValue);
    }

    /**
     * "Copy dashboard to user" creates a dashboard for that user from the caller's dashboard: its segments, time ranges and
     * default segment go along (on every website). Where that copy is refused, the new dashboard still starts without
     * rows left under its id, as in onDashboardCreated().
     */
    public function onDashboardCopied(&$returnedValue, $extraInfo)
    {
        $parameters = isset($extraInfo['parameters']) ? $extraInfo['parameters'] : array();
        $toLogin = isset($parameters['copyToUser']) ? $this->resolveLogin($parameters['copyToUser']) : '';
        $toId = (int) $returnedValue;
        $fromId = isset($parameters['idDashboard']) ? (int) $parameters['idDashboard'] : 0;
        if ($toLogin === '' || $toId < 1) {
            return;
        }
        $copied = false;
        if ($fromId > 0) {
            // where it is refused, the dashboard itself is copied and only the leftovers go
            $this->quietly('copy the segments and time ranges to the dashboard copied to another user', function () use ($fromId, $toLogin, $toId, &$copied) {
                $this->getWidgetSettingsDao()->replaceForDashboard($this->getCurrentLogin(), $fromId, $toLogin, $toId);
                $copied = true;
            });
        }
        if (!$copied) {
            $this->deleteOverridesOf($toLogin, $toId);
        }
    }

    private function deleteOverridesOf($login, $idDashboard)
    {
        $idDashboard = (int) $idDashboard;
        if ($login === '' || $login === null || $idDashboard < 1) {
            return;
        }
        $this->quietly('delete the settings of dashboard ' . $idDashboard, function () use ($login, $idDashboard) {
            $this->getWidgetSettingsDao()->deleteForDashboard($login, $idDashboard);
        });
    }

    /**
     * A saved segment's conditions are changed in Matomo's segment editor (the event comes before the change is
     * stored): the widgets and defaults that use the old conditions follow, only for users who can pick the segment
     * before and after the change (all users while it stays shared, else its owner and the super users) and only on the
     * website where it is offered before and after (on every website only while it stays on all of them, nowhere when it
     * moves from one website to another). A user who can also pick another saved segment with the old conditions keeps
     * their rows, since they may mean that one: everyone where it is shared, else its owner and the super users. Never
     * stops the segment editor.
     *
     * @param int $idSegment
     * @param array $bind the values Matomo is about to store (`definition` among them)
     */
    public function onSegmentUpdate($idSegment, $bind)
    {
        $this->quietly('follow the changed segment ' . $idSegment, function () use ($idSegment, $bind) {
            $old = $this->savedSegment((int) $idSegment);
            if (!is_array($old) || !is_array($bind) || !isset($bind['definition'])) {
                return;
            }
            $from = (string) $old['definition'];
            $to = (string) $bind['definition'];
            if ($from === $to || $to === '') {
                return;
            }
            $sharedBefore = (int) $old['enable_all_users'] === 1;
            $sharedAfter = array_key_exists('enable_all_users', $bind) ? (int) $bind['enable_all_users'] === 1 : $sharedBefore;
            $siteBefore = (int) $old['enable_only_idsite']; // 0: every website
            $siteAfter = array_key_exists('enable_only_idsite', $bind) ? (int) $bind['enable_only_idsite'] : $siteBefore;
            if ($siteBefore !== 0 && $siteAfter !== 0 && $siteBefore !== $siteAfter) {
                return;
            }
            $idSite = $siteBefore !== 0 ? $siteBefore : $siteAfter;

            $keep = array(); // owners of another saved segment with the old conditions
            foreach ($this->otherSavedSegmentsWithDefinition($from, (int) $idSegment, $idSite) as $other) {
                if ((int) $other['enable_all_users'] === 1) {
                    return;
                }
                $keep[] = (string) $other['login'];
            }
            $everyone = $sharedBefore && $sharedAfter;
            $superUsers = !$everyone || $keep ? $this->superUserLogins() : array();
            if ($keep) {
                $keep = array_values(array_unique(array_merge($keep, $superUsers)));
            }
            $logins = $everyone ? null : array_values(array_unique(array_merge(array((string) $old['login']), $superUsers)));
            $this->getWidgetSettingsDao()->followDefinition($from, $to, $logins, $idSite, $keep);
        });
    }

    /** Test seam: Matomo's stored segment (login, definition, enable_all_users, enable_only_idsite), false if none. */
    protected function savedSegment($idSegment)
    {
        return Db::fetchRow(
            'SELECT `login`, `definition`, `enable_all_users`, `enable_only_idsite` FROM ' . Common::prefixTable('segment')
            . ' WHERE `idsegment` = ? AND `deleted` = 0',
            array($idSegment)
        );
    }

    /**
     * Test seam: the other saved segments (not deleted) with these conditions that are offered on this website (0: on any).
     *
     * @return array<int,array<string,mixed>> login, enable_all_users
     */
    protected function otherSavedSegmentsWithDefinition($definition, $idSegment, $idSite)
    {
        return Db::fetchAll(
            'SELECT `login`, `enable_all_users` FROM ' . Common::prefixTable('segment')
            . ' WHERE `definition` = ? AND `deleted` = 0 AND `idsegment` <> ? AND (? = 0 OR `enable_only_idsite` IN (0, ?))',
            array($definition, $idSegment, $idSite, $idSite)
        );
    }

    /** Test seam: the logins with super user access. */
    protected function superUserLogins()
    {
        return array_map(static function ($user) {
            return (string) $user['login'];
        }, (new UsersModel())->getUsersHavingSuperUserAccess());
    }

    /** Test seam: lets unit tests substitute a fake DAO. */
    protected function getWidgetSettingsDao()
    {
        return new Dao\WidgetSettings();
    }

    /** Test seam: the current login needs Matomo's container. */
    protected function getCurrentLogin()
    {
        return Piwik::getCurrentUserLogin();
    }

    /**
     * A login from a request or another plugin, as Matomo stores it: the caller may write it in another case, and this
     * plugin compares logins exactly. Unknown logins stay as given.
     */
    private function resolveLogin($login)
    {
        $login = (string) $login;
        if ($login === '') {
            return '';
        }
        $stored = $this->canonicalLogin($login);

        return $stored !== '' ? $stored : $login;
    }

    /**
     * The stored login of the Matomo user $login resolves to, '' when there is none. When the lookup itself fails, the
     * login counts as existing (returned as given), so a cleanup never removes rows on a doubtful answer.
     */
    protected function canonicalLogin($login)
    {
        try {
            $user = $this->findUser((string) $login);

            return is_array($user) && isset($user['login']) ? (string) $user['login'] : '';
        } catch (\Throwable $e) {
            return (string) $login;
        }
    }

    /** Test seam: Matomo's user row for $login (false or [] when there is none). */
    protected function findUser($login)
    {
        return (new UsersModel())->getUser($login);
    }

    /**
     * A deleted site can never be viewed again, so its per-site widget overrides are dead rows.
     * Only the widget settings are per-site.
     */
    public function deleteSite($idSite)
    {
        $this->quietly('delete the settings of website ' . $idSite, function () use ($idSite) {
            $this->getWidgetSettingsDao()->deleteForSite($idSite);
        });
    }
}
