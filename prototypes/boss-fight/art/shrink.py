"""焼いた画像をスマホ向けに軽くする。元は触らず、models へ上書き用に書く"""
import sys, os; from PIL import Image
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'models')
for n, s, q in (('dragon_body_orm', 1536, 80), ('dragon_body_normal', 3072, 82), ('dragon_body_color', 3072, 80), ('dragon_head_orm', 1024, 82), ('dragon_head_normal', 2048, 86), ('dragon_jaw_orm', 512, 82), ('detail_normal', 1024, 80), ('wing_normal', 1024, 80)):
    p = f'{D}/{n}.jpg'
    if not os.path.exists(p): continue
    i = Image.open(p).convert('RGB'); a = os.path.getsize(p); i = i.resize((s, s), Image.LANCZOS) if i.width > s else i; i.save(p + '.t', 'JPEG', quality=q, subsampling=0 if 'normal' in n else 2)
    if os.path.getsize(p + '.t') < a * .93: os.replace(p + '.t', p)
    else: os.remove(p + '.t')
    print(n, a // 1024, '->', os.path.getsize(p) // 1024)
