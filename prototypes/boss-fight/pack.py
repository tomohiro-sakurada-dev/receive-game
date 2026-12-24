"""models の一覧と大きさを files.js に書く（読み込みの進み表示に使う）"""
import os, json; d = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'models'); f = {n: os.path.getsize(os.path.join(d, n)) for n in sorted(os.listdir(d))}; open(os.path.join(d, '..', 'files.js'), 'w').write('window.FILES = ' + json.dumps(f, indent=1) + ';\n'); print(sum(f.values()) // 1024, 'KB', len(f))
