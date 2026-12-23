<?php

/**
 * Matomo - free/libre analytics platform
 *
 * @link    https://matomo.org
 * @license https://www.gnu.org/licenses/gpl-3.0.html GPL v3 or later
 */

namespace Piwik\Plugins\FeinwerkDashboardSegment;

use Piwik\Common;
use Piwik\Piwik;
use Piwik\Plugins\Dashboard\Model as DashboardModel;
use Piwik\Plugins\FeinwerkDashboardSegment\Dao\WidgetSettings;
use Piwik\Plugins\FeinwerkDashboardSegment\Exception\InvalidRequestException;
use Piwik\Plugins\SegmentEditor\API as SegmentEditorAPI;
use Piwik\Plugins\SitesManager\Model as SitesModel;

/**
 * A dashboard shows the same widgets for every website, but its segments, comparisons and time ranges are stored per
 * website. For a website without any, those of another one can be taken over.
 *
 * Only what the dashboard shows counts: settings of a widget that was closed stay stored and are no settings here.
 */
class SettingsFromWebsite
{
    /** @var WidgetSettings */
    private $dao;

    public function __construct(?WidgetSettings $dao = null)
    {
        $this->dao = $dao ?: new WidgetSettings();
    }

    /**
     * The other websites this dashboard has settings for and the current user may view, by name.
     *
     * @return array<int,array{idsite:int,name:string}>
     */
    public function websites(string $login, int $idDashboard, int $idSite): array
    {
        return $this->named($this->dao->sitesWithSettings($login, $idDashboard, $this->keysOnDashboard($login, $idDashboard)), $idSite);
    }

    /**
     * The same as an offer: empty where the dashboard has settings for this website already.
     *
     * @return array<int,array{idsite:int,name:string}>
     */
    public function offered(string $login, int $idDashboard, int $idSite): array
    {
        if (!$this->dao->hasSettingsElsewhere($login, $idDashboard, $idSite)) {
            return array(); // most dashboards: no need to read the layout
        }
        $sites = $this->dao->sitesWithSettings($login, $idDashboard, $this->keysOnDashboard($login, $idDashboard));
        return in_array($idSite, $sites, true) ? array() : $this->named($sites, $idSite);
    }

    /**
     * Stores the settings of one website for another one. Segments the target website does not have are left out, a
     * comparison together with the widget's own segment; the time range of the same widget is kept.
     *
     * @return array{widgets:int,default:bool,leftOut:array<int,array{segment:string,name:string}>}
     * @throws InvalidRequestException (HTTP 400) when there is nothing to copy or the target has settings already
     */
    public function copy(string $login, int $idDashboard, int $idSite, int $fromIdSite): array
    {
        if ($idSite === $fromIdSite) {
            throw new InvalidRequestException('fromIdSite must be another website than idSite');
        }
        $keys = array_flip($this->keysOnDashboard($login, $idDashboard));
        $rows = array_intersect_key($this->dao->getAllForDashboard($login, $idDashboard, $fromIdSite), $keys);
        if (!$rows) {
            throw new InvalidRequestException('This dashboard has no settings for the website fromIdSite: use one of getWebsitesWithSettings');
        }
        if (array_intersect_key($this->dao->getAllForDashboard($login, $idDashboard, $idSite), $keys)) {
            throw new InvalidRequestException('This dashboard has settings for the website idSite already: remove them first');
        }

        $here = array(); // definition => itself, and the plain form of it => the first definition with that form
        foreach (SegmentEditorAPI::getInstance()->getAll($idSite) as $segment) {
            $definition = (string) $segment['definition'];
            $here['=' . $definition] = $definition;
            $here += array('~' . self::plain($definition) => $definition);
        }
        $leftOut = array();
        foreach ($rows as $key => $row) {
            foreach (array('segment', 'compareSegment') as $column) {
                $definition = (string) $row[$column];
                if ($definition === '' || $definition === SegmentResolver::NONE) {
                    continue;
                }
                $rows[$key][$column] = $here['=' . $definition] ?? $here['~' . self::plain($definition)] ?? null;
                if ($rows[$key][$column] === null) {
                    $leftOut[$definition] = true;
                }
            }
            if ((string) $row['segment'] !== '' && $rows[$key]['segment'] === null) {
                $rows[$key]['compareSegment'] = null; // chosen to stand beside the segment that stays behind
            }
            if (!array_filter($rows[$key], static function ($value) { return (string) $value !== ''; })) {
                unset($rows[$key]);
            }
        }
        if ($rows) {
            $this->dao->insertRows($login, $idDashboard, $idSite, $rows);
        }

        $default = isset($rows[SegmentResolver::DEFAULT_WIDGET_ID]);
        return array(
            'widgets' => count($rows) - ($default ? 1 : 0),
            'default' => $default,
            'leftOut' => $this->withNames(array_map('strval', array_keys($leftOut)), $fromIdSite),
        );
    }

    /**
     * @param string[] $definitions
     * @return array<int,array{segment:string,name:string}> with the definition as the name of one that is not saved
     */
    private function withNames(array $definitions, int $idSite): array
    {
        $names = array();
        if ($definitions) {
            foreach (array_merge(SavedSegments::deletedInUse($idSite), SegmentEditorAPI::getInstance()->getAll($idSite)) as $segment) {
                $names[(string) $segment['definition']] = Common::unsanitizeInputValue((string) $segment['name']);
            }
        }
        return array_map(static function (string $definition) use ($names): array {
            $name = $names[$definition] ?? rawurldecode($definition);
            return array('segment' => $definition, 'name' => mb_check_encoding($name, 'UTF-8') ? $name : $definition);
        }, $definitions);
    }

    /**
     * The conditions as Matomo reads them. Its segment editor saves values encoded twice, a segment made through the API may
     * hold the plain value: the same segment in two forms.
     */
    private static function plain(string $definition): string
    {
        return urldecode(rawurldecode($definition));
    }

    /**
     * @param int[] $idSites
     * @return array<int,array{idsite:int,name:string}>
     */
    private function named(array $idSites, int $idSite): array
    {
        $idSites = array_values(array_filter($idSites, static function (int $id) use ($idSite): bool {
            return $id !== $idSite && Piwik::isUserHasViewAccess($id);
        }));
        $websites = array_map(static function (array $site): array {
            return array('idsite' => (int) $site['idsite'], 'name' => Common::unsanitizeInputValue((string) $site['name']));
        }, (new SitesModel())->getSitesFromIds($idSites));
        usort($websites, static function (array $a, array $b): int {
            return strnatcasecmp($a['name'], $b['name']) ?: $a['idsite'] <=> $b['idsite'];
        });
        return $websites;
    }

    /**
     * The keys settings are stored under for what the dashboard shows: the default segment and the widgets in its layout.
     * A user who never changed their dashboard has none of their own and sees Matomo's default layout.
     *
     * @return string[]
     */
    private function keysOnDashboard(string $login, int $idDashboard): array
    {
        $model = new DashboardModel();
        $layout = (string) ($model->getLayoutForUser($login, $idDashboard)[0]['layout'] ?? '');
        if ($layout === '') {
            $layout = (string) ($model->getLayoutForUser('', 1)[0]['layout'] ?? '');
        }
        $layout = html_entity_decode($layout, ENT_QUOTES | ENT_HTML401, 'UTF-8');
        preg_match_all('/"dsSegId"\s*:\s*"([^"\\\\]+)"/', str_replace('\\"', '"', $layout), $ids);
        return array_values(array_unique(array_merge(array(SegmentResolver::DEFAULT_WIDGET_ID), $ids[1])));
    }
}
