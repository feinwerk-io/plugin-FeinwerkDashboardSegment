<?php

/**
 * Matomo - free/libre analytics platform
 *
 * @link    https://matomo.org
 * @license https://www.gnu.org/licenses/gpl-3.0.html GPL v3 or later
 */

namespace Piwik\Plugins\FeinwerkDashboardSegment;

use Piwik\Common;
use Piwik\Container\StaticContainer;
use Piwik\DataTable\Renderer\Json;
use Piwik\Log\LoggerInterface;
use Piwik\Nonce;
use Piwik\Piwik;
use Piwik\Plugin\Manager as PluginManager;
use Piwik\Plugins\FeinwerkDashboardSegment\ConnectorInstaller\ConnectorInstaller;
use Piwik\Request;
use Piwik\Url;
use Piwik\View;

class Controller extends \Piwik\Plugin\Controller
{
    /**
     * Returns the resolved override map for a dashboard on a site:
     * {
     *   "widgets": {
     *     "<instanceId>": {
     *       "segment": {"action":"set","segment":"..."} | {"action":"remove"},   // optional
     *       "period":  {"period":"day","date":"today"},                           // optional
     *       "compare": {"segment":"..."}                                          // optional, "" for all visits
     *     }
     *   },
     *   "defaultAction": {"action":"set","segment":"..."} | {"action":"remove"} | null,
     *   "sources": [{"idsite":1,"name":"..."}]   // only without settings here: the websites this dashboard has some for
     * }
     */
    public function getSettings()
    {
        Piwik::checkUserIsNotAnonymous();
        $request = Request::fromRequest();

        $idDashboard = $request->getIntegerParameter('idDashboard');
        $idSite = $request->getIntegerParameter('idSite', 0);
        $settings = API::getInstance()->getWidgetSettings($idDashboard, $idSite);

        $widgets = array();
        foreach ($settings['widgets'] as $uniqueId => $row) {
            $entry = array();
            if ($row['segment'] !== null && $row['segment'] !== '') {
                // Per-widget override always wins, so resolve with no default.
                $entry['segment'] = SegmentResolver::resolve($row['segment'], null);
            }
            if ($row['period'] !== null && $row['period'] !== '') {
                $entry['period'] = array('period' => $row['period'], 'date' => $row['date']);
            }
            if ($row['compareSegment'] !== null && $row['compareSegment'] !== '') {
                $entry['compare'] = array('segment' => $row['compareSegment'] === SegmentResolver::NONE ? '' : $row['compareSegment']);
            }
            if (!empty($entry)) {
                $widgets[$uniqueId] = $entry;
            }
        }

        $defaultAction = null;
        if ($settings['default'] !== null) {
            $defaultAction = SegmentResolver::resolve(null, $settings['default']);
        }

        Json::sendHeaderJSON();
        return json_encode(array(
            'widgets'       => (object) $widgets,
            'defaultAction' => $defaultAction,
            'sources'       => $defaultAction ? array() : $this->websitesOnOffer($idDashboard, $idSite),
        ));
    }

    /**
     * An offer that fails must not cost the dashboard its settings.
     *
     * @return array<int,array{idsite:int,name:string}>
     */
    private function websitesOnOffer(int $idDashboard, int $idSite): array
    {
        try {
            return (new SettingsFromWebsite())->offered(Piwik::getCurrentUserLogin(), $idDashboard, $idSite);
        } catch (\Throwable $e) {
            StaticContainer::get(LoggerInterface::class)->warning('FeinwerkDashboardSegment: could not list the websites with settings: {exception}', array('exception' => $e));
            return array();
        }
    }

    /** Takes the settings of this dashboard over from another website; answers what API::copySettingsFromWebsite() does. */
    public function copySettings()
    {
        $this->checkTokenInUrl();
        Piwik::checkUserIsNotAnonymous();

        $request = Request::fromRequest();
        $copied = API::getInstance()->copySettingsFromWebsite(
            $request->getIntegerParameter('idDashboard'),
            $request->getIntegerParameter('idSite', 0),
            $request->getIntegerParameter('fromIdSite', 0)
        );

        Json::sendHeaderJSON();
        return json_encode($copied);
    }

    public function saveWidgetSegment()
    {
        $this->checkTokenInUrl();
        Piwik::checkUserIsNotAnonymous();

        $request = Request::fromRequest();
        // The value comes under its own name ('segmentValue', not 'segment'): ajaxHelper adds the page's 'segment',
        // 'period' and 'date' to every request, which would otherwise replace it. Raw values: the definition is stored
        // as written.
        API::getInstance()->setWidgetSegment(
            $request->getIntegerParameter('idDashboard'),
            $request->getIntegerParameter('idSite', 0),
            $request->getStringParameter('widgetUniqueId', ''),
            $request->getStringParameter('segmentValue', '')
        );

        Json::sendHeaderJSON();
        return json_encode(array('result' => 'success'));
    }

    public function saveWidgetComparison()
    {
        $this->checkTokenInUrl();
        Piwik::checkUserIsNotAnonymous();

        $request = Request::fromRequest();
        // see saveWidgetSegment()
        API::getInstance()->setWidgetComparison(
            $request->getIntegerParameter('idDashboard'),
            $request->getIntegerParameter('idSite', 0),
            $request->getStringParameter('widgetUniqueId', ''),
            $request->getStringParameter('segmentValue', '')
        );

        Json::sendHeaderJSON();
        return json_encode(array('result' => 'success'));
    }

    public function saveWidgetPeriod()
    {
        $this->checkTokenInUrl();
        Piwik::checkUserIsNotAnonymous();

        $request = Request::fromRequest();
        // own names, as in saveWidgetSegment()
        API::getInstance()->setWidgetPeriod(
            $request->getIntegerParameter('idDashboard'),
            $request->getIntegerParameter('idSite', 0),
            $request->getStringParameter('widgetUniqueId', ''),
            $request->getStringParameter('periodValue', ''),
            $request->getStringParameter('dateValue', '')
        );

        Json::sendHeaderJSON();
        return json_encode(array('result' => 'success'));
    }

    public function saveDashboardDefault()
    {
        $this->checkTokenInUrl();
        Piwik::checkUserIsNotAnonymous();

        $request = Request::fromRequest();
        // see saveWidgetSegment()
        API::getInstance()->setDashboardDefaultSegment(
            $request->getIntegerParameter('idDashboard'),
            $request->getIntegerParameter('idSite', 0),
            $request->getStringParameter('segmentValue', '')
        );

        Json::sendHeaderJSON();
        return json_encode(array('result' => 'success'));
    }

    /**
     * The saved segments the current (signed-in) user can pick for a site, for the plugin's menus, as
     * [{definition, name, login, shared, deleted}, ...]: `login` who made it and `shared` whether it is visible to all
     * users (the menus group and mark other users' segments as Matomo's segment selector does), then the segments
     * deleted in Matomo's editor that the user's widgets or defaults on this site still use and the user could see, with
     * `deleted` true (the widget says so), unless a saved segment has the same conditions. On a website without segments
     * of its own the ready-made ones the user may create follow, with their key as `starter` (and as `deleted`: the script
     * of an earlier version in a tab still open knows no `starter` and offers no deleted ones). Routed through this
     * controller (not a direct module=API call) so it runs in the authenticated UI session instead of as the anonymous user.
     */
    public function getSegments()
    {
        Piwik::checkUserIsNotAnonymous();
        $idSite = Request::fromRequest()->getIntegerParameter('idSite', 0);

        $result = array();
        $known = array();
        foreach (\Piwik\Plugins\SegmentEditor\API::getInstance()->getAll($idSite ?: null) as $segment) {
            $known[(string) $segment['definition']] = true;
            $result[] = self::segmentEntry($segment, false);
        }
        $starters = (new StarterSegments())->missing($idSite, array_column($result, 'definition'));
        foreach (SavedSegments::deletedInUse($idSite) as $segment) {
            if (isset($known[(string) $segment['definition']])) {
                continue;
            }
            $known[(string) $segment['definition']] = true;
            $result[] = self::segmentEntry($segment, true);
        }
        foreach ($starters as $starter) {
            $result[] = array('definition' => $starter['definition'], 'name' => $starter['name'], 'starter' => $starter['key'], 'deleted' => true);
        }

        Json::sendHeaderJSON();
        return json_encode($result);
    }

    /**
     * Creates a ready-made segment for the website and returns it as an entry of getSegments(), with `later` true where
     * its figures come with the next archiving run only.
     */
    public function createStarterSegment()
    {
        $this->checkTokenInUrl();
        Piwik::checkUserIsNotAnonymous();

        $request = Request::fromRequest();
        $created = (new StarterSegments())->create(
            $request->getIntegerParameter('idSite', 0),
            $request->getStringParameter('starterKey', '')
        );

        Json::sendHeaderJSON();
        return json_encode(self::segmentEntry($created['segment'], false) + array('later' => $created['later']));
    }

    private static function segmentEntry(array $segment, bool $deleted): array
    {
        return array(
            'definition' => (string) $segment['definition'],
            // Matomo stores the name HTML-escaped ("Visits &gt;10"); the menus set it as text, so it goes out decoded
            'name'       => Common::unsanitizeInputValue((string) $segment['name']),
            'login'      => (string) $segment['login'],
            'shared'     => (int) $segment['enable_all_users'] === 1,
            'deleted'    => $deleted,
        );
    }

    /**
     * Kit: the Feinwerk Connector installer page (ConnectorInstaller/ConnectorInstaller.php). Super users only.
     */
    public function connectorInstaller()
    {
        Piwik::checkUserHasSuperUserAccess();
        $env = ConnectorInstaller::environment();
        $redirect = ConnectorInstaller::redirectFor($env);
        if ($redirect !== null) {
            Url::redirectToUrl($redirect);

            return '';
        }

        return $this->renderConnectorInstaller($env, null);
    }

    /**
     * Kit: the click. Matomo's password check first (it comes back here by GET with these parameters), then the nonce
     * (verified and discarded, as Matomo's own install action does), then install when the files are missing, and
     * activate. Success: on to the connector; any failure: back on the page with Matomo's reason.
     */
    public function connectorInstallerRun()
    {
        Piwik::checkUserHasSuperUserAccess();
        $env = ConnectorInstaller::environment();
        $redirect = ConnectorInstaller::redirectFor($env);
        if ($redirect !== null) {
            // active: the connector; switched off: admin home (never the page's "open the connector" fallback)
            Url::redirectToUrl($redirect);

            return '';
        }
        $state = ConnectorInstaller::decide($env);
        if ($state !== ConnectorInstaller::INSTALL && $state !== ConnectorInstaller::ACTIVATE) {
            return $this->renderConnectorInstaller($env, null);
        }

        $nonce = Common::getRequestVar('nonce', '', 'string');
        $retry = Common::getRequestVar('retry', 0, 'int') === 1;
        $verified = StaticContainer::get(\Piwik\Plugins\Login\PasswordVerifier::class)->requirePasswordVerifiedRecently([
            'module' => ConnectorInstaller::PLUGIN,
            'action' => 'connectorInstallerRun',
            'nonce' => $nonce,
            'retry' => $retry ? 1 : 0,
        ]);
        if (!$verified) {
            // Matomo is sending the user to its password page (it returns only when its redirect is off)
            return '';
        }

        $nonceError = Nonce::verifyNonceWithErrorMessage(ConnectorInstaller::NONCE, $nonce);
        if ($nonceError !== '') {
            // An expired nonce or Matomo's referrer check (seen right after its password step, e.g. after an SSO login):
            // nothing is installed, the page comes back with a fresh button and a short note. A second failure in a row
            // has a lasting cause (proxy, trusted host, origin): then Matomo's own reason, which may hold its FAQ link.
            return $retry
                ? $this->renderConnectorInstaller($env, ['ok' => false, 'message' => $nonceError, 'html' => true])
                : $this->renderConnectorInstaller($env, null, true);
        }
        Nonce::discardNonce(ConnectorInstaller::NONCE);

        $result = ConnectorInstaller::run(
            ConnectorInstaller::usableFiles($env),
            static function (): void {
                (new \Piwik\Plugins\CorePluginsAdmin\PluginInstaller())->installOrUpdatePluginFromMarketplace(ConnectorInstaller::CONNECTOR);
            },
            static function (): void {
                PluginManager::getInstance()->activatePlugin(ConnectorInstaller::CONNECTOR);
            }
        );
        if ($result['ok']) {
            Url::redirectToUrl(ConnectorInstaller::CONNECTOR_URL);
        }

        // the snapshot is from before the click: read the situation the attempt left (downloaded but not activated)
        ConnectorInstaller::forgetEnvironment();

        return $this->renderConnectorInstaller(ConnectorInstaller::environment(), $result);
    }

    /**
     * @param array<string, bool> $env
     * @param array{ok: bool, message: string, html: bool}|null $result
     * @param bool $clickAgain the nonce no longer matched: a fresh button and a short note
     */
    private function renderConnectorInstaller(array $env, ?array $result, bool $clickAgain = false): string
    {
        $view = new View('@FeinwerkDashboardSegment/connectorInstaller');
        // an admin page without a website: setGeneralVariablesView() needs idSite (the menu entry is reached from
        // admin pages without one); the admin variables also send X-Frame-Options as enable_framed_settings says
        $this->setBasicVariablesView($view);
        \Piwik\Plugin\ControllerAdmin::setBasicVariablesAdminView($view);
        $state = ConnectorInstaller::decide($env);
        $view->installerState = $state;
        $view->installerError = $result !== null && !$result['ok'] ? $result : null;
        $view->installerNonce = $state === ConnectorInstaller::INSTALL || $state === ConnectorInstaller::ACTIVATE
            ? Nonce::getNonce(ConnectorInstaller::NONCE)
            : '';
        $view->installerLinks = ConnectorInstaller::manualLinks();
        $view->installerWordPressUrl = ConnectorInstaller::wordpressUrl();
        $view->installerConnectorUrl = ConnectorInstaller::CONNECTOR_URL;
        $view->installerPhpFloor = ConnectorInstaller::PHP_FLOOR;
        $view->installerPluginsAdmin = $env['pluginsAdmin'];
        $view->installerConsoleCommand = ConnectorInstaller::CONSOLE_COMMAND;
        $view->installerClickAgain = $clickAgain;
        // <html lang> and piwik.language: setBasicVariablesView() does not set them on this page
        $view->language = ConnectorInstaller::pageLanguage();

        return $view->render();
    }
}
