<?php

namespace App\Http\Controllers;

use App\Api\RuleReadModel;
use App\Monitoring\Backtester;
use App\Monitoring\RuleChangeException;
use App\Monitoring\RuleChangeService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use InvalidArgumentException;

class RuleController extends Controller
{
    public function rules(RuleReadModel $model): JsonResponse
    {
        return response()->json(['data' => $model->rules()]);
    }

    public function index(Request $request, RuleReadModel $model): JsonResponse
    {
        $f = $request->validate([
            'status' => ['nullable', Rule::in(['pending', 'decided', 'all'])],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'between:1,100'],
        ]);

        return response()->json($model->changes($f['status'] ?? 'all', (int) ($f['page'] ?? 1), (int) ($f['per_page'] ?? 25)));
    }

    public function show(Request $request, int $change, RuleReadModel $model): JsonResponse
    {
        $detail = $model->detail($change, $request->user());

        return $detail === null ? $this->fail(RuleChangeException::notFound($change)) : response()->json($detail);
    }

    public function propose(Request $request, RuleChangeService $svc, RuleReadModel $model): JsonResponse
    {
        $d = $request->validate([
            'code' => ['required', 'string', 'max:64', 'regex:/^[A-Za-z0-9_.-]+$/'],
            'type' => ['required', 'string', 'max:32'],
            'name' => ['required', 'string', 'max:255'],
            'rationale' => ['required', 'string', 'max:4000'],
            'parameters' => ['required', 'array'],
            'severity' => ['required', Rule::in(['low', 'medium', 'high', 'critical'])],
            'reason' => ['required', 'string', 'max:2000'],
        ]);

        try {
            $id = $svc->propose($request->user()->username, $d['code'], $d['type'], $d['name'], $d['rationale'], $d['parameters'], $d['severity'], $d['reason']);
        } catch (RuleChangeException $e) {
            return $this->fail($e);
        }

        return response()->json($model->detail($id, $request->user()), 201);
    }

    public function retire(Request $request, string $code, RuleChangeService $svc, RuleReadModel $model): JsonResponse
    {
        $d = $request->validate(['reason' => ['required', 'string', 'max:2000']]);

        try {
            $id = $svc->proposeRetire($request->user()->username, $code, $d['reason']);
        } catch (RuleChangeException $e) {
            return $this->fail($e);
        }

        return response()->json($model->detail($id, $request->user()), 201);
    }

    public function approve(Request $request, int $change, RuleChangeService $svc, RuleReadModel $model): JsonResponse
    {
        $d = $request->validate(['note' => ['nullable', 'string', 'max:2000']]);

        return $this->act($request, $change, $model, fn () => $svc->approve($change, $request->user()->username, $d['note'] ?? null));
    }

    public function reject(Request $request, int $change, RuleChangeService $svc, RuleReadModel $model): JsonResponse
    {
        $d = $request->validate(['note' => ['required', 'string', 'max:2000']]);

        return $this->act($request, $change, $model, fn () => $svc->reject($change, $request->user()->username, $d['note']));
    }

    public function withdraw(Request $request, int $change, RuleChangeService $svc, RuleReadModel $model): JsonResponse
    {
        return $this->act($request, $change, $model, fn () => $svc->withdraw($change, $request->user()->username));
    }

    public function backtest(Request $request, int $change, Backtester $backtester, RuleReadModel $model): JsonResponse
    {
        $d = $request->validate([
            'from_id' => ['nullable', 'integer', 'min:1'],
            'to_id' => ['nullable', 'integer', 'min:1'],
        ]);

        $req = DB::table('monitoring_rule_change_requests')->where('id', $change)->first();
        if ($req === null) {
            return $this->fail(RuleChangeException::notFound($change));
        }
        if ($req->status !== 'pending') {
            return $this->fail(RuleChangeException::alreadyDecided($change, $req->status));
        }
        if ($req->change_type !== 'define') {
            return response()->json(['reason' => 'INVALID_INPUT', 'message' => 'Only a new rule or a new version can be backtested. Switching a rule off has nothing to replay.'], 422);
        }

        set_time_limit(300); // one long transaction over history; see docs/rules/backtesting.md
        try {
            $backtester->runForRequest($change, $request->user()->username, $d['from_id'] ?? null, $d['to_id'] ?? null);
        } catch (InvalidArgumentException $e) {
            return response()->json(['reason' => 'INVALID_RULE', 'message' => $e->getMessage()], 422);
        }

        return response()->json($model->detail($change, $request->user()));
    }

    /** Runs one decision, then returns the request as it now stands. */
    private function act(Request $request, int $id, RuleReadModel $model, callable $do): JsonResponse
    {
        try {
            $do();
        } catch (RuleChangeException $e) {
            return $this->fail($e);
        }

        return response()->json($model->detail($id, $request->user()));
    }

    private function fail(RuleChangeException $e): JsonResponse
    {
        $status = [
            'REQUEST_NOT_FOUND' => 404, 'UNKNOWN_RULE' => 404,
            'SELF_APPROVAL' => 403, 'NOT_MAKER' => 403,
            'ALREADY_DECIDED' => 409, 'PENDING_EXISTS' => 409,
        ][$e->reason] ?? 422;

        $message = [
            'REQUEST_NOT_FOUND' => "We couldn't find that change request.",
            'UNKNOWN_RULE' => "We couldn't find that rule.",
            'SELF_APPROVAL' => 'You proposed this change, so a different person has to decide it.',
            'NOT_MAKER' => 'Only the person who proposed this change can withdraw it.',
            'ALREADY_DECIDED' => 'Someone has already decided this change. Refresh to see the outcome.',
            'PENDING_EXISTS' => 'This rule already has a change waiting for a decision. Decide or withdraw that one first.',
            'TYPE_MISMATCH' => "A rule's type can't change once it exists. Propose a new rule with a new code instead.",
            'NOTHING_TO_RETIRE' => 'This rule is not live, so there is nothing to switch off.',
        ][$e->reason] ?? $e->getMessage();

        return response()->json(['reason' => $e->reason, 'message' => $message], $status);
    }
}
