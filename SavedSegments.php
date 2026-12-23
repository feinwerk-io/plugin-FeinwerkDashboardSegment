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
use Piwik\Piwik;
use Piwik\Plugins\FeinwerkDashboardSegment\Dao\WidgetSettings;

/**
 * Matomo's saved segments, where its segment editor has no answer of its own.
 */
class SavedSegments
{
    /**
     * Segments deleted in Matomo's segment editor (Matomo keeps them, marked as deleted) that the current user's widgets
     * or defaults on this site still use and the user could see there: their own and shared ones, every one for a super
     * user. The newest first.
     *
     * @return array<int,array<string,mixed>>
     */
    public static function deletedInUse(int $idSite): array
    {
        $inUse = $idSite > 0 ? (new WidgetSettings())->segmentsInUse(Piwik::getCurrentUserLogin(), $idSite) : array();
        if (!$inUse) {
            return array();
        }
        $where = array('`deleted` = 1', '`definition` IN (' . implode(', ', array_fill(0, count($inUse), '?')) . ')');
        $bind = $inUse;
        if ($idSite > 0) {
            $where[] = '(`enable_only_idsite` = 0 OR `enable_only_idsite` = ?)';
            $bind[] = $idSite;
        }
        if (!Piwik::hasUserSuperUserAccess()) {
            // logins compared exactly: "anna" and "Anna" are two Matomo users
            $where[] = '(CAST(`login` AS BINARY) = CAST(? AS BINARY) OR `enable_all_users` = 1)';
            $bind[] = Piwik::getCurrentUserLogin();
        }
        return Db::fetchAll(
            'SELECT `name`, `definition`, `login`, `enable_all_users` FROM ' . Common::prefixTable('segment')
            . ' WHERE ' . implode(' AND ', $where) . ' ORDER BY `ts_last_edit` DESC',
            $bind
        );
    }
}
