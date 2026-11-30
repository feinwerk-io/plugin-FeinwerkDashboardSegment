<?php

/**
 * Matomo - free/libre analytics platform
 *
 * @link    https://matomo.org
 * @license https://www.gnu.org/licenses/gpl-3.0.html GPL v3 or later
 */

namespace Piwik\Plugins\FeinwerkDashboardSegment\tests\Unit;

use PHPUnit\Framework\TestCase;
use Piwik\Http\HttpCodeException;
use Piwik\Plugins\FeinwerkDashboardSegment\API;
use Piwik\Plugins\FeinwerkDashboardSegment\Dao\WidgetSettings;
use Piwik\Plugins\FeinwerkDashboardSegment\Exception\InvalidRequestException;
use Piwik\Plugins\FeinwerkDashboardSegment\Exception\StoredForAnotherUserException;

/**
 * Invalid input answers HTTP 400 and stores nothing; a key held by another user answers HTTP 409 without naming them.
 *
 * @group FeinwerkDashboardSegment
 */
class APIValidationTest extends TestCase
{
    /** @var object */
    private $dao;
    /** @var API */
    private $api;

    protected function setUp(): void
    {
        parent::setUp();
        $this->dao = new class extends WidgetSettings {
            public $calls = array();
            public function __construct()
            {
            }
            public function setSegment($login, $idDashboard, $idSite, $widgetUniqueId, $segment)
            {
                $this->calls[] = array('setSegment', $widgetUniqueId, $segment);
            }
            public function setPeriod($login, $idDashboard, $idSite, $widgetUniqueId, $period, $date)
            {
                $this->calls[] = array('setPeriod', $widgetUniqueId, $period, $date);
            }
            public function clearPeriod($login, $idDashboard, $idSite, $widgetUniqueId)
            {
                $this->calls[] = array('clearPeriod', $widgetUniqueId);
            }
        };
        $this->api = new class ($this->dao) extends API {
            /** @var string|null what Matomo says about the period, null when it can show it */
            public $matomoRefuses = null;
            protected function checkAndGetLogin(int $idSite): string
            {
                return 'alice';
            }
            protected function assertMatomoCanShow(string $period, string $date): void
            {
                if ($this->matomoRefuses !== null) {
                    throw new \Piwik\Plugins\FeinwerkDashboardSegment\Exception\InvalidRequestException($this->matomoRefuses);
                }
            }
        };
    }

    /** @return array<string,array{0:string,1:string}> */
    public static function validPeriods(): array
    {
        return array(
            'day today'       => array('day', 'today'),
            'day yesterday'   => array('day', 'yesterday'),
            'week of a date'  => array('week', '2026-11-02'),
            'last 30 days'    => array('range', 'last30'),
            'previous 7 days' => array('range', 'previous7'),
            'custom range'    => array('range', '2026-10-01,2026-10-31'),
        );
    }

    /** @dataProvider validPeriods */
    public function test_a_period_matomo_can_show_is_stored(string $period, string $date): void
    {
        $this->api->setWidgetPeriod(5, 1, 'widgetA', $period, $date);

        $this->assertSame(array(array('setPeriod', 'widgetA', $period, $date)), $this->dao->calls);
    }

    /** @return array<string,array{0:string,1:string}> */
    public static function invalidPeriods(): array
    {
        return array(
            'unknown period'          => array('quarter', 'today'),
            'range without a span'    => array('range', 'today'),
            'single period with span' => array('day', 'last7'),
            'malformed date'          => array('month', '2026-1-1'),
            'empty date'              => array('day', ''),
            'impossible day'          => array('day', '2026-02-30'),
            'range ending too early'  => array('range', '2026-10-31,2026-10-01'),
        );
    }

    /** @dataProvider invalidPeriods */
    public function test_an_invalid_period_answers_400_and_stores_nothing(string $period, string $date): void
    {
        try {
            $this->api->setWidgetPeriod(5, 1, 'widgetA', $period, $date);
            $this->fail('expected HTTP 400');
        } catch (InvalidRequestException $e) {
            $this->assertSame(400, $e->getCode());
        }
        $this->assertSame(array(), $this->dao->calls);
    }

    public function test_clearing_a_period_needs_no_date(): void
    {
        $this->api->setWidgetPeriod(5, 1, 'widgetA', '', 'anything');

        $this->assertSame(array(array('clearPeriod', 'widgetA')), $this->dao->calls);
    }

    public function test_an_empty_widget_id_answers_400(): void
    {
        foreach (array(
            function () {
                $this->api->setWidgetSegment(5, 1, '  ', 'referrerType==search');
            },
            function () {
                $this->api->setWidgetPeriod(5, 1, '', 'day', 'today');
            },
        ) as $call) {
            try {
                $call();
                $this->fail('expected HTTP 400');
            } catch (InvalidRequestException $e) {
                $this->assertSame(400, $e->getCode());
            }
        }
        $this->assertSame(array(), $this->dao->calls);
    }

    public function test_a_date_error_names_the_allowed_forms(): void
    {
        foreach (array(array('day', 'last7', 'today, yesterday or YYYY-MM-DD'), array('range', 'today', 'lastN, previousN')) as $case) {
            try {
                $this->api->setWidgetPeriod(5, 1, 'widgetA', $case[0], $case[1]);
                $this->fail('expected HTTP 400');
            } catch (InvalidRequestException $e) {
                $this->assertStringContainsString($case[2], $e->getMessage());
            }
        }
    }

    public function test_a_period_matomo_cannot_show_answers_400_and_stores_nothing(): void
    {
        $this->api->matomoRefuses = 'Matomo cannot show period day with date 1985-01-01: before 1991';
        try {
            $this->api->setWidgetPeriod(5, 1, 'widgetA', 'day', '1985-01-01');
            $this->fail('expected HTTP 400');
        } catch (InvalidRequestException $e) {
            $this->assertSame(400, $e->getCode());
        }
        $this->assertSame(array(), $this->dao->calls);
    }

    public function test_a_reserved_or_too_long_widget_id_answers_400(): void
    {
        foreach (array('__dashboard_default__', str_repeat('w', 256)) as $id) {
            foreach (array(
                function () use ($id) {
                    $this->api->setWidgetSegment(5, 1, $id, 'referrerType==search');
                },
                function () use ($id) {
                    $this->api->setWidgetPeriod(5, 1, $id, 'day', 'today');
                },
            ) as $call) {
                try {
                    $call();
                    $this->fail('expected HTTP 400 for ' . substr($id, 0, 30));
                } catch (InvalidRequestException $e) {
                    $this->assertSame(400, $e->getCode());
                }
            }
        }
        $this->api->setWidgetSegment(5, 1, str_repeat('w', 255), 'referrerType==search');
        $this->assertCount(1, $this->dao->calls, '255 characters are fine');
        $this->api->setWidgetSegment(5, 1, str_repeat('ü', 255), 'referrerType==search');
        $this->assertCount(2, $this->dao->calls, '255 characters count as characters, not bytes');
    }

    /** @return array<string,array{0:string,1:string}> */
    public static function segmentForms(): array
    {
        return array(
            'decoded'                  => array('deviceType==smartphone', 'deviceType==smartphone'),
            'whole definition encoded' => array('deviceType%3D%3Dsmartphone', 'deviceType==smartphone'),
            'encoded value stays'      => array('pageUrl=@%2Fshop', 'pageUrl=@%2Fshop'),
            'whole encoded, value too' => array('pageUrl%3D%40%252Fshop', 'pageUrl=@%2Fshop'),
            'does not contain'         => array('pageTitle!@spam%20bot', 'pageTitle!@spam%20bot'),
            'two conditions encoded'   => array('visitCount%3E2%3BdeviceType%3D%3Dsmartphone', 'visitCount>2;deviceType==smartphone'),
            'no segment'               => array('__none__', '__none__'),
        );
    }

    /** @dataProvider segmentForms */
    public function test_a_segment_is_stored_as_matomo_stores_definitions(string $sent, string $stored): void
    {
        $this->api->setWidgetSegment(5, 1, 'widgetA', $sent);

        $this->assertSame(array(array('setSegment', 'widgetA', $stored)), $this->dao->calls);
    }

    public function test_the_exceptions_carry_their_http_code_for_matomo(): void
    {
        $conflict = new StoredForAnotherUserException();

        $this->assertInstanceOf(HttpCodeException::class, new InvalidRequestException('x'));
        $this->assertInstanceOf(HttpCodeException::class, $conflict);
        $this->assertSame(409, $conflict->getCode());
        $this->assertStringContainsString('another user', $conflict->getMessage());
    }
}
