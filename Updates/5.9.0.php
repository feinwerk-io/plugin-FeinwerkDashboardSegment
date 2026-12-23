<?php

/**
 * Matomo - free/libre analytics platform
 *
 * @link    https://matomo.org
 * @license https://www.gnu.org/licenses/gpl-3.0.html GPL v3 or later
 */

namespace Piwik\Plugins\FeinwerkDashboardSegment;

use Piwik\Plugins\FeinwerkDashboardSegment\Dao\WidgetSettings;
use Piwik\Updater;
use Piwik\Updater\Migration\Factory as MigrationFactory;
use Piwik\Updates as PiwikUpdates;

/**
 * Adds the column for the segment a widget is compared with to the widget settings table. Checks the table first: nothing
 * to do (and no migration shown) when the column exists or the table does not. Not a log table, so no major update. The
 * 6.x line has the same change under its own version.
 */
class Updates_5_9_0 extends PiwikUpdates
{
    /** @var MigrationFactory */
    private $migration;

    public function __construct(MigrationFactory $factory)
    {
        $this->migration = $factory;
    }

    public function getMigrations(Updater $updater)
    {
        if (!(new WidgetSettings())->lacksCompareColumn()) {
            return array();
        }

        return array(
            $this->migration->db->addColumn('dashboard_widget_settings', 'compare_segment', WidgetSettings::COMPARE_COLUMN_TYPE),
        );
    }

    public function doUpdate(Updater $updater)
    {
        $updater->executeMigrations(__FILE__, $this->getMigrations($updater));
    }
}
