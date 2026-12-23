<?php

/**
 * Matomo - free/libre analytics platform
 *
 * @link    https://matomo.org
 * @license https://www.gnu.org/licenses/gpl-3.0.html GPL v3 or later
 */

namespace Piwik\Plugins\FeinwerkDashboardSegment\Dao;

use Piwik\Common;
use Piwik\Db;
use Piwik\DbHelper;
use Piwik\Plugins\FeinwerkDashboardSegment\Exception\StoredForAnotherUserException;
use Piwik\Plugins\FeinwerkDashboardSegment\SegmentResolver;

/**
 * One row per (login, dashboard, site, widget instance). A row may carry a segment override, a segment to compare with
 * and/or a period/date override independently; the row is removed once none remains.
 *
 * Logins are compared exactly. Matomo 5.0 created plugin tables with the server's default collation, which can treat two
 * different Matomo users as one ("Anna" and "anna", depending on the collation also "ß" and "ss"). The column `login`
 * therefore gets the binary collation of its character set (install, and an update for existing tables), so each login
 * has its own keys. Until that update has run, every query keyed by login adds a binary comparison, and an upsert refuses
 * a key that another login holds instead of overwriting that user's row.
 *
 * The column `compare_segment` comes with an update too. Where Matomo does not ask for updates in the browser, the files run
 * on the earlier table until `./console core:update`: everything but the comparison itself works there as before.
 */
class WidgetSettings
{
    /** the binary comparison every login-keyed query adds after `login` = ? (which keeps the primary key usable) */
    private const EXACT_LOGIN = 'CAST(`login` AS BINARY) = CAST(? AS BINARY)';

    /** the type of `compare_segment`: a definition, SegmentResolver::NONE for all visits, or null for no comparison */
    public const COMPARE_COLUMN_TYPE = 'TEXT NULL DEFAULT NULL';

    private $table = 'dashboard_widget_settings';
    private $tablePrefixed;
    /** whether the table was seen with the column of the comparison (it never goes away again) */
    private $compares = false;

    public function __construct()
    {
        $this->tablePrefixed = Common::prefixTable($this->table);
    }

    public function install()
    {
        DbHelper::createTable($this->table, "
            `login` VARCHAR(100) NOT NULL,
            `iddashboard` INT(10) UNSIGNED NOT NULL,
            `idsite` INT(10) UNSIGNED NOT NULL,
            `widget_uniqueid` VARCHAR(255) NOT NULL,
            `segment` TEXT NULL DEFAULT NULL,
            `period` VARCHAR(50) NULL DEFAULT NULL,
            `date` VARCHAR(50) NULL DEFAULT NULL,
            `compare_segment` TEXT NULL DEFAULT NULL,
            PRIMARY KEY (`login`, `iddashboard`, `idsite`, `widget_uniqueid`)");
        // the table's character set is the server's or Matomo's choice: give `login` its binary collation afterwards
        $type = $this->exactLoginColumnType();
        if ($type !== null) {
            Db::exec(sprintf('ALTER TABLE `%s` MODIFY COLUMN `login` %s', $this->tablePrefixed, $type));
        }
        // a table that was there already (the plugin's former name kept it) has the columns of its own time
        if ($this->lacksCompareColumn()) {
            Db::exec(sprintf('ALTER TABLE `%s` ADD COLUMN `compare_segment` %s', $this->tablePrefixed, self::COMPARE_COLUMN_TYPE));
        }
    }

    /** Whether the table exists without the column of the comparison. The update for existing tables and install() use it. */
    public function lacksCompareColumn(): bool
    {
        $columns = array_map(static function ($row) {
            return strtolower((string) $row['name']);
        }, Db::fetchAll(
            'SELECT `COLUMN_NAME` AS name FROM `information_schema`.`COLUMNS`
              WHERE `TABLE_SCHEMA` = DATABASE() AND `TABLE_NAME` = ?',
            array($this->tablePrefixed)
        ));

        return $columns && !in_array('compare_segment', $columns, true);
    }

    /** The column of the comparison as a part of a column list, '' on the table of an earlier version. */
    private function compareColumn(string $format = ', `compare_segment`'): string
    {
        $this->compares = $this->compares || !$this->lacksCompareColumn();
        return $this->compares ? $format : '';
    }

    /**
     * The column type that makes `login` compare exactly (the binary collation of the column's own character set), or
     * null when the column already compares exactly or the table does not exist. The update for existing tables and
     * install() both use it.
     */
    public function exactLoginColumnType()
    {
        $column = Db::fetchRow(
            'SELECT `CHARACTER_SET_NAME` AS cs, `COLLATION_NAME` AS coll FROM `information_schema`.`COLUMNS`
              WHERE `TABLE_SCHEMA` = DATABASE() AND `TABLE_NAME` = ? AND `COLUMN_NAME` = ?',
            array($this->tablePrefixed, 'login')
        );
        if (empty($column) || empty($column['cs']) || substr((string) $column['coll'], -4) === '_bin') {
            return null;
        }
        if (!preg_match('/^[a-z0-9]+$/', (string) $column['cs'])) {
            return null;
        }

        return sprintf('VARCHAR(100) CHARACTER SET %1$s COLLATE %1$s_bin NOT NULL', $column['cs']);
    }

    public function uninstall()
    {
        Db::query(sprintf('DROP TABLE IF EXISTS `%s`', $this->tablePrefixed));
    }

    /**
     * A key (login, dashboard, site, widget) that the collation matches for another login cannot hold this user's row:
     * ON DUPLICATE KEY would update the other user's row. Refuse; the save fails visibly.
     */
    private function assertKeyNotHeldByAnotherLogin($login, $idDashboard, $idSite, $widgetUniqueId)
    {
        $rows = Db::fetchAll(
            sprintf('SELECT `login` FROM `%s` WHERE `login` = ? AND `iddashboard` = ? AND `idsite` = ? AND `widget_uniqueid` = ?', $this->tablePrefixed),
            array($login, (int) $idDashboard, (int) $idSite, $widgetUniqueId)
        );
        foreach ($rows as $row) {
            if ((string) $row['login'] !== (string) $login) {
                throw new StoredForAnotherUserException();
            }
        }
    }

    /**
     * The keys a copy would write, (target login, target dashboard, site, widget) for every source row, must not be held
     * by another login the collation matches for the target login. One query; the database compares the keys with the
     * same collation as the primary key.
     */
    private function assertCopyTargetNotHeldByAnotherLogin($fromLogin, $fromIdDashboard, $toLogin, $toIdDashboard)
    {
        $held = Db::fetchOne(
            sprintf(
                'SELECT COUNT(*) FROM `%1$s` src JOIN `%1$s` dst
                    ON dst.`login` = ? AND CAST(dst.`login` AS BINARY) <> CAST(? AS BINARY) AND dst.`iddashboard` = ?
                    AND dst.`idsite` = src.`idsite` AND dst.`widget_uniqueid` = src.`widget_uniqueid`
                 WHERE src.`login` = ? AND CAST(src.`login` AS BINARY) = CAST(? AS BINARY) AND src.`iddashboard` = ?',
                $this->tablePrefixed
            ),
            array($toLogin, $toLogin, (int) $toIdDashboard, $fromLogin, $fromLogin, (int) $fromIdDashboard)
        );
        if ((int) $held > 0) {
            throw new StoredForAnotherUserException();
        }
    }

    /**
     * Stored logins that are a Matomo user's login in another case ("BOB" for the user "bob", for example written when an
     * administrator copied a dashboard to a login typed that way): stored login => the user's login. A stored login that
     * is exactly a user's login, or matches no user or several, is left alone. Two queries; runs only in the update that
     * gives `login` its binary collation, which would otherwise hide those rows from their owner.
     *
     * @return array<string,string>
     */
    public function loginsToRewrite()
    {
        $users = array_map(static function ($row) {
            return (string) $row['login'];
        }, Db::fetchAll(sprintf('SELECT `login` FROM `%s`', Common::prefixTable('user'))));
        $exact = array_flip($users);
        $byLower = array();
        foreach ($users as $user) {
            $byLower[mb_strtolower($user, 'UTF-8')][] = $user;
        }

        $rewrites = array();
        foreach (Db::fetchAll(sprintf('SELECT `login` FROM `%s`', $this->tablePrefixed)) as $row) {
            $stored = (string) $row['login'];
            if (isset($exact[$stored]) || isset($rewrites[$stored])) {
                continue;
            }
            $candidates = $byLower[mb_strtolower($stored, 'UTF-8')] ?? array();
            if (count($candidates) === 1) {
                $rewrites[$stored] = $candidates[0];
            }
        }
        return $rewrites;
    }

    /** the statement that moves the rows of one stored login to another (bound: new login, stored login) */
    public function rewriteLoginSql()
    {
        return sprintf('UPDATE `%s` SET `login` = ? WHERE ' . self::EXACT_LOGIN, $this->tablePrefixed);
    }

    /** Upsert only the segment column (leaves any other setting of the widget untouched). */
    public function setSegment($login, $idDashboard, $idSite, $widgetUniqueId, $segment)
    {
        $this->upsertSegmentColumn('segment', $login, $idDashboard, $idSite, $widgetUniqueId, $segment);
    }

    /** Upsert only the segment to compare with (leaves any other setting of the widget untouched). */
    public function setCompareSegment($login, $idDashboard, $idSite, $widgetUniqueId, $segment)
    {
        if ($this->compareColumn() === '') {
            throw new \RuntimeException('The database update of Feinwerk Dashboard Segment has not run yet: run ./console core:update');
        }
        $this->upsertSegmentColumn('compare_segment', $login, $idDashboard, $idSite, $widgetUniqueId, $segment);
    }

    /** @param string $column `segment` or `compare_segment` */
    private function upsertSegmentColumn(string $column, $login, $idDashboard, $idSite, $widgetUniqueId, $segment)
    {
        $this->assertKeyNotHeldByAnotherLogin($login, $idDashboard, $idSite, $widgetUniqueId);
        $sql = sprintf(
            'INSERT INTO `%1$s` (`login`, `iddashboard`, `idsite`, `widget_uniqueid`, `%2$s`)
             VALUES (?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE `%2$s` = VALUES(`%2$s`)',
            $this->tablePrefixed,
            $column
        );
        Db::query($sql, array($login, (int) $idDashboard, (int) $idSite, $widgetUniqueId, $segment));
    }

    /** Upsert only the period/date columns (leaves any other setting of the widget untouched). */
    public function setPeriod($login, $idDashboard, $idSite, $widgetUniqueId, $period, $date)
    {
        $this->assertKeyNotHeldByAnotherLogin($login, $idDashboard, $idSite, $widgetUniqueId);
        $sql = sprintf(
            'INSERT INTO `%s` (`login`, `iddashboard`, `idsite`, `widget_uniqueid`, `period`, `date`)
             VALUES (?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE `period` = VALUES(`period`), `date` = VALUES(`date`)',
            $this->tablePrefixed
        );
        Db::query($sql, array($login, (int) $idDashboard, (int) $idSite, $widgetUniqueId, $period, $date));
    }

    public function clearSegment($login, $idDashboard, $idSite, $widgetUniqueId)
    {
        $this->clearColumns('`segment` = NULL', $login, $idDashboard, $idSite, $widgetUniqueId);
    }

    public function clearCompareSegment($login, $idDashboard, $idSite, $widgetUniqueId)
    {
        if ($this->compareColumn() === '') {
            return; // the earlier table holds no comparison
        }
        $this->clearColumns('`compare_segment` = NULL', $login, $idDashboard, $idSite, $widgetUniqueId);
    }

    public function clearPeriod($login, $idDashboard, $idSite, $widgetUniqueId)
    {
        $this->clearColumns('`period` = NULL, `date` = NULL', $login, $idDashboard, $idSite, $widgetUniqueId);
    }

    private function clearColumns(string $assignments, $login, $idDashboard, $idSite, $widgetUniqueId)
    {
        Db::query(
            sprintf('UPDATE `%s` SET ' . $assignments . ' WHERE `login` = ? AND ' . self::EXACT_LOGIN . ' AND `iddashboard` = ? AND `idsite` = ? AND `widget_uniqueid` = ?', $this->tablePrefixed),
            array($login, $login, (int) $idDashboard, (int) $idSite, $widgetUniqueId)
        );
        $this->deleteIfEmpty($login, $idDashboard, $idSite, $widgetUniqueId);
    }

    private function deleteIfEmpty($login, $idDashboard, $idSite, $widgetUniqueId)
    {
        Db::query(
            sprintf("DELETE FROM `%s` WHERE `login` = ? AND " . self::EXACT_LOGIN . " AND `iddashboard` = ? AND `idsite` = ? AND `widget_uniqueid` = ?
                     AND (`segment` IS NULL OR `segment` = '')%s
                     AND `period` IS NULL", $this->tablePrefixed, $this->compareColumn(" AND (`compare_segment` IS NULL OR `compare_segment` = '')")),
            array($login, $login, (int) $idDashboard, (int) $idSite, $widgetUniqueId)
        );
    }

    /**
     * @return array<string,array{segment:?string,period:?string,date:?string,compareSegment:?string}>
     */
    public function getAllForDashboard($login, $idDashboard, $idSite)
    {
        // every column, so this read on each dashboard needs no look at the table's columns first
        $rows = Db::fetchAll(
            sprintf('SELECT * FROM `%s` WHERE `login` = ? AND ' . self::EXACT_LOGIN . ' AND `iddashboard` = ? AND `idsite` = ?', $this->tablePrefixed),
            array($login, $login, (int) $idDashboard, (int) $idSite)
        );

        $map = array();
        foreach ($rows as $row) {
            $map[$row['widget_uniqueid']] = array(
                'segment' => $row['segment'],
                'period'  => $row['period'],
                'date'    => $row['date'],
                'compareSegment' => $row['compare_segment'] ?? null,
            );
        }
        return $map;
    }

    /** Whether one dashboard has rows for another website than this one. */
    public function hasSettingsElsewhere($login, $idDashboard, $idSite)
    {
        return (bool) Db::fetchOne(
            sprintf('SELECT 1 FROM `%s` WHERE `login` = ? AND ' . self::EXACT_LOGIN . ' AND `iddashboard` = ? AND `idsite` <> ? LIMIT 1', $this->tablePrefixed),
            array($login, $login, (int) $idDashboard, (int) $idSite)
        );
    }

    /**
     * The websites one dashboard has settings for, counting only the rows with these keys (widget instance ids and the key
     * of the default segment).
     *
     * @param string[] $keys not empty
     * @return int[]
     */
    public function sitesWithSettings($login, $idDashboard, array $keys)
    {
        $rows = Db::fetchAll(
            sprintf('SELECT DISTINCT `idsite` FROM `%s` WHERE `login` = ? AND ' . self::EXACT_LOGIN . ' AND `iddashboard` = ?
                 AND `widget_uniqueid` IN (%s)', $this->tablePrefixed, implode(', ', array_fill(0, count($keys), '?'))),
            array_merge(array($login, $login, (int) $idDashboard), array_values($keys))
        );
        return array_map('intval', array_column($rows, 'idsite'));
    }

    /**
     * Stores several rows of one dashboard and website at once, in the shape of getAllForDashboard(). A row that is there
     * by now stays as it is.
     *
     * @param array<string,array{segment:?string,period:?string,date:?string,compareSegment:?string}> $rows not empty
     */
    public function insertRows($login, $idDashboard, $idSite, array $rows)
    {
        $keys = array_map('strval', array_keys($rows));
        $held = Db::fetchAll(
            sprintf('SELECT `login` FROM `%s` WHERE `login` = ? AND `iddashboard` = ? AND `idsite` = ? AND `widget_uniqueid` IN (%s)',
                $this->tablePrefixed, implode(', ', array_fill(0, count($keys), '?'))),
            array_merge(array($login, (int) $idDashboard, (int) $idSite), $keys)
        );
        foreach ($held as $row) {
            if ((string) $row['login'] !== (string) $login) {
                throw new StoredForAnotherUserException();
            }
        }

        $compare = $this->compareColumn();
        $bind = array();
        foreach ($rows as $key => $row) {
            array_push($bind, $login, (int) $idDashboard, (int) $idSite, (string) $key, $row['segment'], $row['period'], $row['date']);
            if ($compare !== '') {
                $bind[] = $row['compareSegment'];
            }
        }
        Db::query(
            sprintf('INSERT INTO `%s` (`login`, `iddashboard`, `idsite`, `widget_uniqueid`, `segment`, `period`, `date`%s)
                 VALUES %s ON DUPLICATE KEY UPDATE `idsite` = VALUES(`idsite`)',
                $this->tablePrefixed, $compare, implode(', ', array_fill(0, count($rows), '(?, ?, ?, ?, ?, ?, ?' . ($compare === '' ? '' : ', ?') . ')'))),
            $bind
        );
    }

    /**
     * The segments this login's widgets (their own and the one they compare with) and defaults use on a website (every
     * dashboard), each once, from at most 500 different pairs.
     *
     * @return string[]
     */
    public function segmentsInUse($login, $idSite)
    {
        $rows = Db::fetchAll(
            sprintf('SELECT DISTINCT `segment`%s FROM `%s` WHERE `login` = ? AND ' . self::EXACT_LOGIN . ' AND `idsite` = ?
                 AND (`segment` IS NOT NULL%s) LIMIT 500', $this->compareColumn(), $this->tablePrefixed, $this->compareColumn(' OR `compare_segment` IS NOT NULL')),
            array($login, $login, (int) $idSite)
        );
        $used = array_merge(array_column($rows, 'segment'), array_column($rows, 'compare_segment'));
        return array_values(array_unique(array_filter(array_map('strval', $used), static function ($segment) {
            return $segment !== '' && $segment !== SegmentResolver::NONE;
        })));
    }

    /**
     * A saved segment's conditions changed: rows that use the old ones, as the widget's segment or as the one it compares
     * with, take the new ones. `$logins`: only rows of these
     * logins (compared exactly), null for every login; `$idSite`: only rows of that website, 0 for every website.
     *
     * `$keep`: rows of these logins stay as they are.
     *
     * @param string[]|null $logins
     * @param string[] $keep
     */
    public function followDefinition($old, $new, $logins, $idSite, array $keep = array())
    {
        $where = array();
        $bind = array($new, $old);
        if (is_array($logins)) {
            if (!$logins) {
                return;
            }
            $where[] = 'CAST(`login` AS BINARY) IN (' . implode(', ', array_fill(0, count($logins), 'CAST(? AS BINARY)')) . ')';
            $bind = array_merge($bind, array_values($logins));
        }
        if ($keep) {
            $where[] = 'CAST(`login` AS BINARY) NOT IN (' . implode(', ', array_fill(0, count($keep), 'CAST(? AS BINARY)')) . ')';
            $bind = array_merge($bind, array_values($keep));
        }
        if ((int) $idSite > 0) {
            $where[] = '`idsite` = ?';
            $bind[] = (int) $idSite;
        }
        $and = $where ? ' AND ' . implode(' AND ', $where) : '';
        Db::query(sprintf('UPDATE `%s` SET `segment` = ? WHERE `segment` = ?' . $and, $this->tablePrefixed), $bind);
        if ($this->compareColumn() !== '') {
            Db::query(sprintf('UPDATE `%s` SET `compare_segment` = ? WHERE `compare_segment` = ?' . $and, $this->tablePrefixed), $bind);
        }
    }

    /** Delete every row stored exactly under this login (another login the collation conflates keeps its rows). */
    public function deleteAllForUser($login)
    {
        Db::query(
            sprintf('DELETE FROM `%s` WHERE `login` = ? AND ' . self::EXACT_LOGIN, $this->tablePrefixed),
            array($login, $login)
        );
    }

    /**
     * The logins stored in this table that may be $login in another spelling: those the column's collation matches
     * (before the binary collation, "Anna" and "anna", depending on the collation also "ß" and "ss") and those equal to it
     * ignoring case (after it). The user-deletion cleanup decides per stored login. A small scan that runs only when a
     * Matomo user is deleted.
     *
     * @return string[]
     */
    public function storedLoginsMatching($login)
    {
        // no DISTINCT: it would merge "Anna" and "anna" under the collation; the exact spellings are deduplicated here
        $rows = Db::fetchAll(
            sprintf('SELECT `login` FROM `%s` WHERE `login` = ? OR LOWER(`login`) = LOWER(?)', $this->tablePrefixed),
            array($login, $login)
        );

        return array_values(array_unique(array_map(static function ($row) {
            return (string) $row['login'];
        }, $rows)));
    }

    /** Remove every override row for one site (all users/dashboards). Used when a site is deleted. */
    public function deleteForSite($idSite)
    {
        Db::query(
            sprintf('DELETE FROM `%s` WHERE `idsite` = ?', $this->tablePrefixed),
            array((int) $idSite)
        );
    }

    /** Remove all overrides for one dashboard (all sites). Used before re-syncing a linked dashboard. */
    public function deleteForDashboard($login, $idDashboard)
    {
        Db::query(
            sprintf('DELETE FROM `%s` WHERE `login` = ? AND ' . self::EXACT_LOGIN . ' AND `iddashboard` = ?', $this->tablePrefixed),
            array($login, $login, (int) $idDashboard)
        );
    }

    /**
     * Whether two dashboards hold the same override rows, across all sites (logins compared exactly). Lets a sync of an
     * unchanged copy end with two reads instead of a delete and an insert.
     */
    public function sameOverrides($fromLogin, $fromIdDashboard, $toLogin, $toIdDashboard)
    {
        return $this->overrideRows($fromLogin, $fromIdDashboard) === $this->overrideRows($toLogin, $toIdDashboard);
    }

    /** @return array<int,array<string,mixed>> the dashboard's rows in a fixed order, without login and dashboard */
    private function overrideRows($login, $idDashboard)
    {
        return array_map(static function (array $row): array {
            unset($row['login'], $row['iddashboard']);
            return $row;
        }, Db::fetchAll(
            sprintf('SELECT * FROM `%s` WHERE `login` = ? AND ' . self::EXACT_LOGIN
                . ' AND `iddashboard` = ? ORDER BY `idsite`, `widget_uniqueid`', $this->tablePrefixed),
            array($login, $login, (int) $idDashboard)
        ));
    }

    /**
     * The target dashboard's override rows become a copy of the source's. The refusal (another login holds a target key)
     * comes before anything is deleted, so a copy that cannot be written keeps its rows.
     */
    public function replaceForDashboard($fromLogin, $fromIdDashboard, $toLogin, $toIdDashboard)
    {
        $this->assertCopyTargetNotHeldByAnotherLogin($fromLogin, $fromIdDashboard, $toLogin, $toIdDashboard);
        $this->deleteForDashboard($toLogin, $toIdDashboard);
        $this->insertCopy($fromLogin, $fromIdDashboard, $toLogin, $toIdDashboard);
    }

    private function insertCopy($fromLogin, $fromIdDashboard, $toLogin, $toIdDashboard)
    {
        Db::query(
            sprintf(
                'INSERT INTO `%1$s` (`login`, `iddashboard`, `idsite`, `widget_uniqueid`, `segment`, `period`, `date`%2$s)
                 SELECT ?, ?, `idsite`, `widget_uniqueid`, `segment`, `period`, `date`%2$s FROM `%1$s`
                 WHERE `login` = ? AND ' . self::EXACT_LOGIN . ' AND `iddashboard` = ?',
                $this->tablePrefixed,
                $this->compareColumn()
            ),
            array($toLogin, (int) $toIdDashboard, $fromLogin, $fromLogin, (int) $fromIdDashboard)
        );
    }
}
