<?php

/**
 * Matomo - free/libre analytics platform
 *
 * @link    https://matomo.org
 * @license https://www.gnu.org/licenses/gpl-3.0.html GPL v3 or later
 */

namespace Piwik\Plugins\FeinwerkDashboardSegment\tests\Integration;

use Piwik\API\Request;
use Piwik\API\ResponseBuilder;
use Piwik\Plugins\FeinwerkDashboardSegment\API;
use Piwik\Plugins\FeinwerkDashboardSegment\Controller;
use Piwik\Plugins\FeinwerkDashboardSegment\Dao\WidgetSettings;
use Piwik\Tests\Framework\Fixture;
use Piwik\Tests\Framework\Mock\FakeAccess;
use Piwik\Tests\Framework\TestCase\IntegrationTestCase;

/**
 * What a client receives from the plugin, with Matomo's real ResponseBuilder: Matomo cuts top-level lists of API answers
 * to filter_limit (100 by default). The settings and the menus' segment list must arrive complete.
 *
 * @group FeinwerkDashboardSegment
 */
class ApiAnswerTest extends IntegrationTestCase
{
    /** @var array<string, mixed> */
    private $get = [];

    public function provideContainerConfig()
    {
        return ['Piwik\\Access' => new FakeAccess()];
    }

    public function setUp(): void
    {
        parent::setUp();
        FakeAccess::$superUser = true;
        FakeAccess::$superUserLogin = 'superUserLogin';
        Fixture::createWebsite('2026-01-01 00:00:00', 0, 'Shop', 'https://shop.example', 1, null, null, 'UTC');
        (new WidgetSettings())->install();
        $this->get = $_GET;
    }

    public function tearDown(): void
    {
        $_GET = $this->get;
        parent::tearDown();
    }

    /** @return mixed */
    private function answer(array $value)
    {
        $builder = new ResponseBuilder('json', ['idSite' => '1', 'format' => 'json', 'filter_limit' => '100']);

        return json_decode((string) $builder->getResponse($value, 'FeinwerkDashboardSegment', 'getWidgetSettings'), true);
    }

    public function test_all_widgets_arrive_beyond_the_default_limit(): void
    {
        $api = API::getInstance();
        for ($i = 0; $i < 130; $i++) {
            $api->setWidgetPeriod(5, 1, 'w' . $i, 'day', 'yesterday');
        }

        // Matomo cuts a plain top-level list
        self::assertCount(100, $this->answer(range(1, 130)));

        self::assertCount(130, $this->answer($api->getWidgetSettings(5, 1))['widgets']);
    }

    public function test_the_menus_list_all_segments_beyond_the_default_limit(): void
    {
        for ($i = 0; $i < 105; $i++) {
            Request::processRequest('SegmentEditor.add', [
                // strings, as an HTTP request sends them (Matomo 6 keeps scalar types in processRequest)
                'name' => 'Segment ' . $i, 'definition' => 'visitCount>' . $i, 'idSite' => '1',
                'autoArchive' => '0', 'enabledAllUsers' => '1',
            ]);
        }
        $_GET['idSite'] = '1';
        $_GET['filter_limit'] = '100';

        self::assertCount(105, json_decode((new Controller())->getSegments(), true));
    }
}
