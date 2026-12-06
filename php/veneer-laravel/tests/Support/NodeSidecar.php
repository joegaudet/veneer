<?php

declare(strict_types=1);

namespace Veneer\Laravel\Tests\Support;

use ErrorException;
use RuntimeException;

/**
 * The real render sidecar of @veneer-ts/ssr in a Node process, with the blog app of the tests of
 * the package, for the e2e tests. It listens on 127.0.0.1 and a free port. Build the packages
 * first: pnpm build in the root of the monorepo. VENEER_NODE sets the node command, and
 * VENEER_ROOT sets the root of the monorepo. It is NodeSidecar of the Rails gem
 * (ruby/veneer-core/test/support/node_sidecar.rb).
 */
final class NodeSidecar
{
    public const START_SECONDS = 30;

    /** The token of the sidecar of withToken(). */
    public const TOKEN = 'e2e-laravel-token-0123456789abcdef0123';

    private static ?self $instance = null;

    private static ?self $withToken = null;

    /** @param resource $process */
    private function __construct(private $process, private readonly string $log, public readonly string $url) {}

    /** Starts one sidecar for all the tests of the process, and stops it at the end. */
    public static function instance(): self
    {
        if (self::$instance === null) {
            self::$instance = self::start();
            register_shutdown_function(fn () => self::$instance?->stop());
        }

        return self::$instance;
    }

    /** Starts one sidecar that needs TOKEN for all the tests of the process, and stops it at the end. */
    public static function withToken(): self
    {
        if (self::$withToken === null) {
            self::$withToken = self::start(self::TOKEN);
            register_shutdown_function(fn () => self::$withToken?->stop());
        }

        return self::$withToken;
    }

    /**
     * Starts a sidecar. With a token, the sidecar needs it (VENEER_SIDECAR_TOKEN). With no token,
     * the sidecar gets no VENEER_SIDECAR_TOKEN, also when the environment of the tests has one.
     */
    public static function start(?string $token = null): self
    {
        $root = getenv('VENEER_ROOT') ?: dirname(__DIR__, 4);
        $cli = "{$root}/packages/ssr/dist/cli.js";
        $app = "{$root}/packages/ssr/tests/fixtures/blog-app.mjs";
        if (! is_file($cli)) {
            throw new RuntimeException("{$cli} is not there. Run pnpm build in {$root}.");
        }
        $node = getenv('VENEER_NODE') ?: 'node';

        // The output goes to a file and not to a pipe: a full pipe stops the sidecar.
        $log = tempnam(sys_get_temp_dir(), 'veneer-sidecar-');
        $error = "The command \"{$node}\" did not start. Put Node 24 on the PATH, or set VENEER_NODE.";
        try {
            $env = getenv();
            unset($env['VENEER_SIDECAR_TOKEN']);
            if ($token !== null) {
                $env['VENEER_SIDECAR_TOKEN'] = $token;
            }
            $process = proc_open([$node, $cli, $app, '--port', '0'], [
                0 => ['file', '/dev/null', 'r'],
                1 => ['file', $log, 'w'],
                2 => ['file', $log, 'a'],
            ], $pipes, null, $env);
        } catch (ErrorException $warning) {
            // Laravel changes the warning of proc_open() into an ErrorException.
            throw new RuntimeException($error, 0, $warning);
        }
        if ($process === false) {
            throw new RuntimeException($error);
        }

        $deadline = microtime(true) + self::START_SECONDS;
        while (microtime(true) < $deadline) {
            $output = (string) file_get_contents($log);
            if (preg_match('#listening on (http://127\.0\.0\.1:\d+)#', $output, $match) === 1) {
                return new self($process, $log, $match[1]);
            }
            if (! proc_get_status($process)['running']) {
                proc_close($process);
                throw new RuntimeException("The sidecar stopped before it listened. Is \"{$node}\" Node 24?\n{$output}");
            }
            usleep(50_000);
        }
        proc_terminate($process);
        proc_close($process);

        throw new RuntimeException('The sidecar did not listen in '.self::START_SECONDS." seconds:\n".file_get_contents($log));
    }

    public function stop(): void
    {
        if (is_resource($this->process)) {
            proc_terminate($this->process);
            proc_close($this->process);
        }
        @unlink($this->log);
    }
}
