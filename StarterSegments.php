<?php

/**
 * Matomo - free/libre analytics platform
 *
 * @link    https://matomo.org
 * @license https://www.gnu.org/licenses/gpl-3.0.html GPL v3 or later
 */

namespace Piwik\Plugins\FeinwerkDashboardSegment;

use Piwik\API\Request;
use Piwik\ArchiveProcessor\Rules;
use Piwik\Piwik;
use Piwik\Plugin\Manager as PluginManager;
use Piwik\Plugins\FeinwerkDashboardSegment\Exception\InvalidRequestException;
use Piwik\Plugins\SegmentEditor\API as SegmentEditorAPI;
use Piwik\Plugins\SegmentEditor\SegmentEditor;
use Piwik\Segment;

/**
 * Ready-made segments for a website that has none yet: common ones a click in the plugin's menus creates in Matomo, as
 * the user's own segment for that website. The same can be done with Matomo's API method SegmentEditor.add.
 */
class StarterSegments
{
    /** key => conditions and name (a translation key) */
    private const TEMPLATES = array(
        'mobile'    => array('deviceType==smartphone,deviceType==phablet', 'FeinwerkDashboardSegment_StarterMobile'),
        // Returning visitors and returning customers. Not as "visitorType==returning,visitorType==returningCustomer": Matomo
        // computes a part of exactly those conditions for its own figures, takes the segment for processed then and shows
        // "There is no data" instead of its note that a new segment is processed with the next archiving run
        'returning' => array('visitorType!=new', 'FeinwerkDashboardSegment_StarterReturning'),
        'search'    => array('referrerType==search', 'FeinwerkDashboardSegment_StarterSearch'),
        'ai'        => array('referrerType==ai', 'FeinwerkDashboardSegment_StarterAi'),
    );

    /**
     * The ready-made segments the current user may create for this website, named in the user's language: none where
     * Matomo would refuse a new segment, and only those whose conditions this Matomo knows (AI assistants as a kind of
     * their own came with a later Matomo 5; a dimension may belong to a plugin that is switched off).
     *
     * @return array<int,array{key:string,name:string,definition:string}>
     */
    public function offered(int $idSite): array
    {
        if (
            $idSite <= 0
            || !PluginManager::getInstance()->isPluginActivated('SegmentEditor')
            || !SegmentEditorAPI::getInstance()->isUserCanAddNewSegment($idSite)
            || $this->autoArchive() === null
        ) {
            return array();
        }
        $offered = array();
        foreach (self::TEMPLATES as $key => $template) {
            if ($this->isKnownToMatomo($template[0], $idSite)) {
                $offered[] = array('key' => $key, 'name' => Piwik::translate($template[1]), 'definition' => $template[0]);
            }
        }
        return $offered;
    }

    /**
     * Those not saved yet, for a website that has no other segments: a segment of another kind means that the website
     * has its own, and nothing is offered any more.
     *
     * @param array<int,string> $saved the conditions of the segments the user sees on this website
     * @return array<int,array{key:string,name:string,definition:string}>
     */
    public function missing(int $idSite, array $saved): array
    {
        $templates = array_column(self::TEMPLATES, 0);
        $saved = array_map(static function (string $definition) use ($templates): string {
            return in_array($definition, $templates, true) ? $definition : rawurldecode($definition); // Matomo keeps both forms
        }, $saved);
        if (array_diff($saved, $templates) || !array_diff($templates, $saved)) {
            return array();
        }
        return array_values(array_filter($this->offered($idSite), static function (array $starter) use ($saved): bool {
            return !in_array($starter['definition'], $saved, true);
        }));
    }

    /**
     * Creates one of them, or finds the segment with its conditions that the user already sees on this website.
     *
     * @return array{segment:array<string,mixed>,later:bool} the saved segment as Matomo returns it, and whether its
     *         figures come with the next archiving run only
     * @throws InvalidRequestException (HTTP 400) for a key that is not offered
     */
    public function create(int $idSite, string $key): array
    {
        $offered = array_column($this->offered($idSite), null, 'key');
        if (!isset($offered[$key])) {
            throw new InvalidRequestException($offered
                ? 'starterKey must be one of: ' . implode(', ', array_keys($offered))
                : 'You cannot create segments for this website.');
        }
        $definition = $offered[$key]['definition'];
        foreach (SegmentEditorAPI::getInstance()->getAll($idSite) as $segment) {
            if (in_array($definition, array((string) $segment['definition'], rawurldecode((string) $segment['definition'])), true)) {
                return array('segment' => $segment, 'later' => false);
            }
        }
        $autoArchive = $this->autoArchive();
        // through Matomo's API, as its segment editor saves a segment; strings, as an HTTP request sends them
        $id = Request::processRequest('SegmentEditor.add', array(
            'name'            => $offered[$key]['name'],
            'definition'      => $definition,
            'idSite'          => (string) $idSite,
            'autoArchive'     => (string) $autoArchive,
            'enabledAllUsers' => '0',
        ), array());
        return array('segment' => SegmentEditorAPI::getInstance()->get((int) $id), 'later' => $autoArchive === 1);
    }

    /**
     * How the segment is processed, as Matomo's segment editor chooses it for a new one: 0 = in real time, 1 = ahead by
     * the archiving cron job, where page views do not start archiving. Null where Matomo allows neither.
     */
    private function autoArchive(): ?int
    {
        if (!Rules::isBrowserTriggerEnabled()) {
            return 1;
        }
        return SegmentEditor::isCreateRealtimeSegmentsEnabled() ? 0 : null;
    }

    private function isKnownToMatomo(string $definition, int $idSite): bool
    {
        try {
            return (new Segment($definition, array($idSite)))->getHash() !== '';
        } catch (\Exception $e) {
            return false;
        }
    }
}
