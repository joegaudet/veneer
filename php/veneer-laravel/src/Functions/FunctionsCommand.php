<?php

declare(strict_types=1);

namespace Veneer\Laravel\Functions;

use Illuminate\Console\Command;
use Veneer\Laravel\Veneer;

/**
 * php artisan veneer:functions --out resources/js/server-functions.json
 *
 * Writes the manifest of the server functions: the JSON Schema of the args and of the result of
 * each function. `veneer functions` of the Ember app reads it. No route serves it.
 */
final class FunctionsCommand extends Command
{
    protected $signature = 'veneer:functions {--out= : The manifest file. Without it, the manifest goes to the standard output.}';

    protected $description = 'Write the manifest of the Veneer server functions';

    public function handle(Veneer $veneer): int
    {
        $json = $veneer->manifestJson();
        $out = $this->option('out');
        if ($out === null || $out === '') {
            $this->output->write($json, false, \Symfony\Component\Console\Output\OutputInterface::OUTPUT_RAW);

            return self::SUCCESS;
        }
        if (file_put_contents($out, $json) === false) {
            $this->error("veneer: cannot write {$out}");

            return self::FAILURE;
        }
        $this->info('veneer: wrote '.count($veneer->functions())." functions to {$out}");

        return self::SUCCESS;
    }
}
