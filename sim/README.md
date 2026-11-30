# sim（G2 最適化）

選び方の式を比べるシミュレーション。`simulate.py` は中間発表で使ったものの写し（元は `docs/presentation/sim/`。発表の記録として、元のほうは変えない）。

```bash
python3 sim/simulate.py   # 結果は sim/results.json
```

今の `simulate.py` は、`steps/optimize/rank.mjs` の式を Python で書き直したもの。式を変えたら、ここも合わせて直す。
JavaScript の `rankSteps` をそのまま呼ぶ形に作り直すと、式とシミュレーションがずれなくなる（G2 の「シミュレーションの整備」）。
