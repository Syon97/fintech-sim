<?php

namespace App\Api;

use App\Models\User;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;

/**
 * Read side for rule administration. Wording and permission hints ("can") are decided
 * here so the screen never has to work out who may do what.
 */
final class RuleReadModel
{
    /** @return array<int, array<string, mixed>> */
    public function rules(): array
    {
        $live = DB::table('monitoring_rule_versions')->where('status', 'active')->get()->keyBy('rule_id');
        $pending = DB::table('monitoring_rule_change_requests')->where('status', 'pending')->get()->keyBy('rule_code');
        $names = $this->names($pending->pluck('maker')->all());

        return DB::table('monitoring_rules')->orderBy('code')->get()->map(function ($r) use ($live, $pending, $names) {
            $v = $live->get($r->id);
            $p = $pending->get($r->code);

            return [
                'code' => $r->code,
                'name' => $r->name,
                'type' => $r->type,
                'rationale' => $r->rationale,
                'live' => $v ? $this->version($v) : null,
                'pending' => $p ? [
                    'id' => (int) $p->id,
                    'change_type' => $p->change_type,
                    'maker' => $this->person($p->maker, $names),
                ] : null,
            ];
        })->all();
    }

    /** @return array<string, mixed> */
    public function changes(string $status, int $page, int $perPage): array
    {
        $q = DB::table('monitoring_rule_change_requests as c')
            ->leftJoin('monitoring_rules as r', 'r.code', '=', 'c.rule_code')
            ->select('c.*', 'r.name as current_name');
        if ($status === 'pending') {
            $q->where('c.status', 'pending');
        } elseif ($status === 'decided') {
            $q->where('c.status', '<>', 'pending');
        }

        $total = (clone $q)->count();
        $rows = $q->orderByDesc('c.id')->forPage($page, $perPage)->get();
        $names = $this->names($rows->pluck('maker')->merge($rows->pluck('checker'))->filter()->all());

        return [
            'data' => $rows->map(fn ($c) => [
                'id' => (int) $c->id,
                'status' => $c->status,
                'change_type' => $c->change_type,
                'rule_code' => $c->rule_code,
                'rule_name' => $c->name ?? $c->current_name ?? $c->rule_code,
                'reason' => $c->reason,
                'maker' => $this->person($c->maker, $names),
                'checker' => $c->checker ? $this->person($c->checker, $names) : null,
                'created_at' => $this->iso($c->created_at),
                'decided_at' => $this->iso($c->decided_at),
            ])->all(),
            'page' => $page,
            'per_page' => $perPage,
            'total' => $total,
        ];
    }

    /** @return array<string, mixed>|null */
    public function detail(int $id, User $user): ?array
    {
        $c = DB::table('monitoring_rule_change_requests')->where('id', $id)->first();
        if ($c === null) {
            return null;
        }

        $rule = DB::table('monitoring_rules')->where('code', $c->rule_code)->first();
        $live = $rule === null ? null : DB::table('monitoring_rule_versions')
            ->where('rule_id', $rule->id)->where('status', 'active')->first();

        $backtests = DB::table('monitoring_backtests')->where('change_request_id', $id)->orderByDesc('id')->limit(5)->get();
        $names = $this->names(array_filter([$c->maker, $c->checker, ...$backtests->pluck('requested_by')->all()]));

        $pending = $c->status === 'pending';
        $isMaker = $c->maker === strtolower($user->username);
        $gate = Gate::forUser($user);
        $canDecide = $pending && ! $isMaker && $gate->allows('rules.decide');

        return [
            'id' => (int) $c->id,
            'status' => $c->status,
            'change_type' => $c->change_type,
            'rule_code' => $c->rule_code,
            'rule_name' => $c->name ?? $rule?->name ?? $c->rule_code,
            'reason' => $c->reason,
            'maker' => $this->person($c->maker, $names),
            'checker' => $c->checker ? $this->person($c->checker, $names) : null,
            'decision_note' => $c->decision_note,
            'created_at' => $this->iso($c->created_at),
            'decided_at' => $this->iso($c->decided_at),
            'proposal' => $c->change_type === 'define' ? [
                'rule_type' => $c->rule_type,
                'name' => $c->name,
                'rationale' => $c->rationale,
                'severity' => $c->severity,
                'parameters' => json_decode($c->parameters, true),
            ] : null,
            'current' => $live ? $this->version($live) + ['name' => $rule->name] : null,
            'backtests' => $backtests->map(fn ($b) => [
                'id' => (int) $b->id,
                'requested_by' => $this->person($b->requested_by, $names),
                'created_at' => $this->iso($b->created_at),
                'result' => json_decode($b->result, true),
            ])->all(),
            'timeline' => $this->timeline($c, $names),
            'can' => [
                'approve' => $canDecide,
                'reject' => $canDecide,
                'withdraw' => $pending && $isMaker && $gate->allows('rules.propose'),
                'backtest' => $pending && $c->change_type === 'define' && $gate->allows('rules.backtest'),
            ],
            // Shown instead of silently hiding the buttons: people should know why.
            'blocked_reason' => $pending && $isMaker && $gate->allows('rules.decide')
                ? 'You proposed this change, so a different person has to decide it. Ask another rule admin.'
                : null,
        ];
    }

    /** @return array<int, array<string, mixed>> */
    private function timeline(object $c, array $names): array
    {
        $maker = $this->person($c->maker, $names)['name'];
        $what = $c->change_type === 'retire'
            ? 'proposed switching this rule off'
            : (DB::table('monitoring_rules')->where('code', $c->rule_code)->exists() ? 'proposed a new version of this rule' : 'proposed a new rule');

        $items = [['at' => $this->iso($c->created_at), 'sentence' => "$maker $what.", 'note' => $c->reason]];

        if ($c->status === 'approved') {
            $checker = $this->person($c->checker, $names)['name'];
            $items[] = ['at' => $this->iso($c->decided_at), 'note' => $c->decision_note, 'sentence' => $c->change_type === 'retire'
                ? "$checker approved it and the rule was switched off."
                : "$checker approved it and the new version went live."];
        } elseif ($c->status === 'rejected') {
            $items[] = ['at' => $this->iso($c->decided_at), 'note' => $c->decision_note,
                'sentence' => $this->person($c->checker, $names)['name'] . ' rejected it.'];
        } elseif ($c->status === 'withdrawn') {
            $items[] = ['at' => $this->iso($c->decided_at), 'note' => null, 'sentence' => "$maker withdrew it."];
        }

        return $items;
    }

    /** @return array<string, mixed> */
    private function version(object $v): array
    {
        return [
            'id' => (int) $v->id,
            'version' => (int) $v->version,
            'severity' => $v->severity,
            'parameters' => json_decode($v->parameters, true),
        ];
    }

    /** @return array{username: string, name: string} */
    private function person(string $username, array $names): array
    {
        return ['username' => $username, 'name' => $names[$username] ?? $username];
    }

    /** @param array<int, string> $usernames @return array<string, string> */
    private function names(array $usernames): array
    {
        $usernames = array_values(array_unique($usernames));

        return $usernames === [] ? [] : DB::table('users')->whereIn('username', $usernames)->pluck('name', 'username')->all();
    }

    private function iso(?string $value): ?string
    {
        return $value === null ? null : Carbon::parse($value)->utc()->toIso8601String();
    }
}
