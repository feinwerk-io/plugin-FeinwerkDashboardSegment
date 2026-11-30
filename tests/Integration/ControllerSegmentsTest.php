<?php

/**
 * Matomo - free/libre analytics platform
 *
 * @link    https://matomo.org
 * @license https://www.gnu.org/licenses/gpl-3.0.html GPL v3 or later
 */

namespace Piwik\Plugins\FeinwerkDashboardSegment\tests\Integration;

use Piwik\Plugins\FeinwerkDashboardSegment\Controller;
use Piwik\API\Request;
use Piwik\Tests\Framework\Fixture;
use Piwik\Tests\Framework\Mock\FakeAccess;
use Piwik\Tests\Framework\TestCase\IntegrationTestCase;

/**
 * The segment list of the plugin's menus: names go out as plain text. Matomo stores a segment name HTML-escaped
 * ("Visits &gt;10"), and the menus set the name as text, so an escaped name showed its entities.
 *
 * @group FeinwerkDashboardSegment
 */
class ControllerSegmentsTest extends IntegrationTestCase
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
        $this->get = $_GET;
        $_GET['idSite'] = '1';
    }

    public function tearDown(): void
    {
        $_GET = $this->get;
        parent::tearDown();
    }

    public function test_segment_names_go_out_as_plain_text(): void
    {
        // through Matomo's API, as its segment editor saves it (Matomo stores the name escaped)
        Request::processRequest('SegmentEditor.add', [
            'name' => 'Visits >10 & "more"',
            'definition' => 'visitCount>10',
            // strings, as an HTTP request sends them (Matomo 6 keeps scalar types in processRequest)
            'idSite' => '1',
            'autoArchive' => '0',
            'enabledAllUsers' => '1',
        ]);

        $list = json_decode((new Controller())->getSegments(), true);

        $names = array_column($list, 'name');
        self::assertContains('Visits >10 & "more"', $names, 'the name as the user typed it: ' . json_encode($names));
    }
}
