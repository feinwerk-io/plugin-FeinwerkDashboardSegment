<?php

/**
 * Matomo - free/libre analytics platform
 *
 * @link    https://matomo.org
 * @license https://www.gnu.org/licenses/gpl-3.0.html GPL v3 or later
 */

namespace Piwik\Plugins\FeinwerkDashboardSegment;

use Piwik\Config;
use Piwik\Log;
use Piwik\Option;
use Piwik\Plugin\Manager;

/**
 * Takes over from DashboardSegment, the name this plugin was published under before it became
 * FeinwerkDashboardSegment. Every step is idempotent and does nothing once the old plugin is gone.
 *
 * DashboardSegment must never be uninstalled through Matomo after the takeover: its uninstall()
 * would drop the tables this plugin keeps using. It is therefore retired here — deactivated,
 * removed from the installed plugins and deleted — without running its uninstall().
 */
class PredecessorTakeover
{
    public const PREDECESSOR = 'DashboardSegment';

    /**
     * Deactivates and forgets the predecessor without running its uninstall(). Called once
     * this plugin has been activated (event PluginManager.pluginActivated).
     */
    public function retirePredecessor(): void
    {
        $old = self::PREDECESSOR;
        $manager = Manager::getInstance();

        try {
            $manager->deactivatePlugin($old);
        } catch (\Throwable $e) {
            Log::warning('FeinwerkDashboardSegment: could not deactivate ' . $old . ': ' . $e->getMessage());
        }

        // Forget the predecessor in the config — also as fallback if deactivating it failed.
        $config = Config::getInstance();
        $changed = false;
        foreach (['Plugins' => 'Plugins', 'PluginsInstalled' => 'PluginsInstalled'] as $sectionName => $key) {
            $section = $config->$sectionName;
            $list = $section[$key] ?? [];
            if (in_array($old, $list, true)) {
                $section[$key] = array_values(array_diff($list, [$old]));
                $config->$sectionName = $section;
                $changed = true;
            }
        }
        if ($changed) {
            $config->forceSave();
        }

        foreach (['version_' . $old, 'LastPluginActivation.' . $old, 'LastPluginDeactivation.' . $old] as $option) {
            Option::delete($option);
        }

        if ($this->isPredecessorOnDisk()) {
            try {
                Manager::deletePluginFromFilesystem($old);
            } catch (\Throwable $e) {
                Log::warning('FeinwerkDashboardSegment: could not delete the folder of ' . $old . ': ' . $e->getMessage());
            }
        }
    }

    private function isPredecessorOnDisk(): bool
    {
        $manifest = Manager::getPluginDirectory(self::PREDECESSOR) . '/plugin.json';
        if (!is_file($manifest)) {
            return false;
        }
        $json = json_decode((string) file_get_contents($manifest), true);

        return is_array($json) && ($json['name'] ?? null) === self::PREDECESSOR;
    }
}
