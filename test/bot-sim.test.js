import test from 'node:test';
import assert from 'node:assert/strict';
import { TaizhouGame } from '../src/engine/game.js';
import { decideBotAction } from '../src/engine/bot.js';

test('4名 AI 机器人连续完整对局 12 局无异常、全程零和结算', () => {
  const game = new TaizhouGame();

  for (let r = 0; r < 12; r++) {
    game.startRound();
    let steps = 0;

    while (game.phase !== 'ROUND_OVER') {
      steps++;
      assert.ok(steps < 600, `第 ${r + 1} 局步数异常超过上限`);

      if (game.phase === 'TURN_ACTION') {
        const seat = game.currentTurn;
        const action = decideBotAction(game, seat);
        assert.ok(action, `座位 ${seat} 必须返回有效动作`);
        const res = game.performAction(seat, action);
        assert.equal(res.ok, true, `动作失败: ${res.error}`);
      } else if (game.phase === 'CLAIM_WINDOW') {
        const seats = Object.keys(game.pendingClaim.claimsBySeat).map(Number);
        for (const s of seats) {
          if (game.phase !== 'CLAIM_WINDOW') break;
          if (!game.pendingClaim.decisions[s]) {
            const action = decideBotAction(game, s);
            assert.ok(action);
            const res = game.performAction(s, action);
            assert.equal(res.ok, true, `响应失败: ${res.error}`);
          }
        }
      }
    }

    assert.ok(game.roundSettlement, '结束时必须有结算数据');
    const roundSum = game.roundSettlement.deltas.reduce((a, b) => a + b, 0);
    assert.equal(roundSum, 0, '单局结算必须严格零和');
    const totalSum = game.scores.reduce((a, b) => a + b, 0);
    assert.equal(totalSum, 0, '累计总分必须严格零和');
  }
});
