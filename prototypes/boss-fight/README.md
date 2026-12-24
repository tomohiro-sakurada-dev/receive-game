# ラスボス戦 見た目と動きの試作（仕切り直し版）

黒竜1体と主人公サルサ。`index.html` を静的サーバーで開く（three.js 0.170 を jsDelivr から読む）。

- `art/` Blender（`bpy`）で彫って質感を焼く道具。`dragon.py body|head`、`hero.py`、`stage.py`、`membrane.py`、`shrink.py`（画像を軽くする）
- `models/` 焼き上がった軽いモデルと画像
- `rig.js` 竜の骨と動き / `dragon.js` 竜の表示 / `hero.js` 主人公の動きと布 / `scene.js` 舞台・煙・剣・棘 / `main.js` カメラと操作
- `pack.py` モデルを差し替えたら実行し、`files.js`（読み込み量の一覧）を作り直す
