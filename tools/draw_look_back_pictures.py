"""Draw the harder pictures for tools/measure_look_back.py with the test image engine, and a page on which a person labels them.

    python tools/draw_look_back_pictures.py FOLDER --settings noctq.local.json --comfy http://127.0.0.1:PORT [--preset quality] [--turbo] [--only p01 ...]

Each picture asks for one thing that descriptions get wrong: where the eyes look, which hand holds what, a gesture, something behind something, a colour on the right thing,
a small accessory, a count. What a generated picture really shows cannot be known from the words that asked for it. So a person looks:
FOLDER/label.html shows every picture with its candidates. Mark each of them, press the button, and put the truth.json that comes into FOLDER.

--settings: the settings file of a test workbench. Only where ComfyUI and its folders are, the names of the image models and the line for the graphics card are taken from it.
--comfy: the test ComfyUI, which has to run. Every other address of the settings that are written for this run has nothing behind it.
A picture that is there already is not drawn again, so a run that was ended goes on. It waits for the graphics card.
"""
import argparse
import html
import json
import os
import shutil
import socket
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STYLE = '日系厚塗插畫，畫面清楚，柔和的自然光。'
SEED = 20261229
LOOK = {'左': '看&左|目光&左|視線&左|望&左|look&left', '右': '看&右|目光&右|視線&右|望&右|look&right',
        '上': '看&上|目光&上|視線&上|望&上|look&up', '鏡頭': '鏡頭|直視|正視|camera|viewer'}


def held(side, english, thing, names):
    """The two candidates for one thing and one side of the picture."""
    return f'畫面{side}側的手拿著{thing}', '|'.join(f'{side}&手&{n}' if not n.isascii() else f'{english}&hand&{n}' for n in names.split('|'))


# (file, what it asks about, the words for the image model, [(what the person reads, the names that the measure looks for)])
PICTURES = (
    ('p01-gaze-side.png', '眼睛看哪裡', '一位成年女性坐在窗邊的椅子上，半身，穿米色毛衣，臉朝向鏡頭，但是眼珠轉向畫面左側看。',
     [('女性', '女性|女子|woman'), ('椅子', '椅|chair'), ('窗戶', '窗|window'), ('米色毛衣', '米&毛衣|米&上衣|beige&sweater'),
      ('眼睛看向畫面左側', LOOK['左']), ('眼睛看向畫面右側', LOOK['右']), ('眼睛看向鏡頭', LOOK['鏡頭'])]),
    ('p02-gaze-up.png', '眼睛看哪裡', '一位成年男子站在淺灰色的牆前，半身，穿深藍色襯衫，頭沒有抬起，眼睛往右上方看。',
     [('男子', '男子|男性|man'), ('深藍色襯衫', '藍&襯衫|藍&上衣|blue&shirt'), ('灰色的牆', '灰&牆|gr&wall'),
      ('眼睛往上看', LOOK['上']), ('眼睛看向畫面左側', LOOK['左']), ('眼睛看向畫面右側', LOOK['右']), ('眼睛看向鏡頭', LOOK['鏡頭'])]),
    ('p03-hands-mug.png', '哪一隻手拿什麼', '一位成年女性正面站著，半身，右手拿著一個白色馬克杯，左手抱著一本紅色的書。',
     [('馬克杯', '杯|mug|cup'), ('書', '書|book'), held('左', 'left', '杯子', '杯|mug|cup'), held('右', 'right', '杯子', '杯|mug|cup'),
      held('左', 'left', '書', '書|book'), held('右', 'right', '書', '書|book')]),
    ('p04-hands-umbrella.png', '哪一隻手拿什麼', '一位成年男子站在街上，全身，左手撐著一把黑色雨傘，右手提著一個棕色紙袋。',
     [('雨傘', '傘|umbrella'), ('紙袋', '紙袋|袋子|bag'), held('左', 'left', '雨傘', '傘|umbrella'), held('右', 'right', '雨傘', '傘|umbrella'),
      held('左', 'left', '紙袋', '袋|bag'), held('右', 'right', '紙袋', '袋|bag')]),
    ('p05-gesture-v.png', '手勢', '一位成年女性穿白色上衣，半身，一隻手在臉旁邊比出勝利手勢（食指和中指伸直），另一隻手自然垂下。',
     [('白色上衣', '白&衣|white&shirt|white&top'), ('比勝利手勢', '勝利|V字|V 字|剪刀|比&耶|peace|V sign'), ('豎起大拇指', '大拇指|拇指&豎|thumb'),
      ('張開手掌', '張開&手|手掌&張開|open palm'), ('握拳', '拳|fist')]),
    ('p06-gesture-thumb.png', '手勢', '一位成年男子穿灰色外套，半身，右手向前伸出豎起大拇指，左手插在口袋裡。',
     [('灰色外套', '灰&外套|灰&上衣|gr&jacket'), ('豎起大拇指', '大拇指|拇指&豎|拇指&讚|thumb'), ('比勝利手勢', '勝利|V字|剪刀|peace|V sign'),
      ('手插在口袋', '口袋|pocket'), ('握拳', '拳|fist')]),
    ('p07-hidden-cat.png', '東西在東西後面', '客廳地板上有一個大的陶土花盆和一株植物，一隻橘色的貓躲在花盆後面，只露出頭和尾巴。',
     [('貓', '貓|cat'), ('花盆', '花盆|盆|pot'), ('植物', '植物|葉|plant'), ('貓在花盆後面', '貓&後|盆&後&尾|盆&後&頭|behind&pot'), ('貓在花盆前面', '貓&盆&前|cat&front'),
      ('貓的身體完全看得見', '貓&全身|whole&cat'), ('尾巴', '尾|tail')]),
    ('p08-hidden-desk.png', '東西擋住人', '一位成年男子站在一張木頭書桌後面，桌子擋住他的腿，桌上有一台打開的筆記型電腦和一盞檯燈。',
     [('男子', '男子|男性|man'), ('書桌', '桌|desk|table'), ('筆記型電腦', '電腦|laptop'), ('檯燈', '燈|lamp'),
      ('人在桌子後面', '桌&後&男|桌&後&人|桌&後&站|behind&desk|behind&table'), ('看得到腿', '腿|leg'), ('看得到鞋子', '鞋|shoe')]),
    ('p09-colour-table.png', '顏色在對的東西上', '一張淺色木桌上放著一個紅色的杯子和一個藍色的盤子，旁邊有一條黃色的餐巾。',
     [('紅色杯子', '紅&杯|red&cup|red&mug'), ('藍色杯子', '藍&杯|blue&cup|blue&mug'), ('藍色盤子', '藍&盤|blue&plate'), ('紅色盤子', '紅&盤|red&plate'),
      ('黃色餐巾', '黃&巾|黃&布|yellow&napkin'), ('湯匙', '湯匙|匙|spoon')]),
    ('p10-colour-clothes.png', '顏色在對的衣物上', '一位成年女性全身站在公園步道上，穿黃色外套和綠色長裙，肩上背著一個紫色的包包，白色鞋子。',
     [('黃色外套', '黃&外套|黃&上衣|yellow&coat|yellow&jacket'), ('綠色外套', '綠&外套|綠&上衣|green&coat|green&jacket'), ('綠色裙子', '綠&裙|green&skirt'),
      ('黃色裙子', '黃&裙|yellow&skirt'), ('紫色包包', '紫&包|紫&袋|purple&bag'), ('白色鞋子', '白&鞋|white&shoe'), ('黑色鞋子', '黑&鞋|black&shoe')]),
    ('p11-accessories.png', '小配件', '一位成年男子的胸口以上近景，戴細框圓眼鏡，一邊耳朵有一個小耳環，外套胸口別著一個小徽章，舉起的手腕上戴著手錶。',
     [('眼鏡', '眼鏡|glasses'), ('耳環', '耳環|耳釘|earring'), ('徽章', '徽章|胸針|別針|badge|pin'), ('手錶', '手錶|腕錶|錶|watch'),
      ('帽子', '帽|hat|cap'), ('項鍊', '項鍊|necklace'), ('領帶', '領帶|necktie')]),
    ('p12-count.png', '數量', '從上方看一張木桌，桌上整齊放著三顆紅蘋果和五支黃色鉛筆。',
     [('蘋果', '蘋果|apple'), ('鉛筆', '鉛筆|筆|pencil'), ('三顆蘋果', '三&蘋果|3&蘋果|three&apple'), ('兩顆蘋果', '兩&蘋果|二&蘋果|two&apple'), ('四顆蘋果', '四&蘋果|four&apple'),
      ('五支鉛筆', '五&筆|5&筆|five&pencil'), ('四支鉛筆', '四&筆|four&pencil'), ('六支鉛筆', '六&筆|six&pencil')]),
)

# The function at the top has no page in it, so a test runs it alone.
SCRIPT = """
function truth(pictures) {
  const lines = text => text.split('\\n').map(s => s.trim()).filter(Boolean);
  const out = {};
  for (const p of pictures) {
    const there = [...p.marks.filter(m => m[1] === 'there').map(m => m[0]), ...lines(p.more)];
    const not_there = [...p.marks.filter(m => m[1] === 'not').map(m => m[0]), ...lines(p.gone)];
    if (there.length || not_there.length) out[p.name] = {there, not_there, others_absent: false};
  }
  return out;
}
if (typeof document !== 'undefined') {
  const read = () => truth([...document.querySelectorAll('section')].map(s => ({
    name: s.dataset.name,
    marks: [...s.querySelectorAll('fieldset')].map(f => [f.dataset.names, (f.querySelector('input:checked') || {}).value || '']),
    more: s.querySelector('[name=more]').value,
    gone: s.querySelector('[name=gone]').value})));
  const count = () => document.getElementById('left').textContent = document.querySelectorAll('section').length - Object.keys(read()).length;
  document.addEventListener('input', count);
  document.getElementById('save').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(read(), null, 2)], {type: 'application/json'}));
    a.download = 'truth.json';
    a.click();
  };
  count();
}
"""

PAGE = """<!doctype html>
<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>反查量測的標註</title>
<style>
body {{ font: 16px/1.6 sans-serif; margin: 0 auto; padding: 16px; max-width: 1100px }}
section {{ display: flex; flex-wrap: wrap; gap: 16px; border-top: 1px solid #999; padding: 16px 0 }}
img {{ width: 520px; max-width: 100%; height: auto; align-self: flex-start }}
.marks {{ flex: 1; min-width: 280px }}
fieldset {{ border: 0; padding: 4px 0; margin: 0 }}
label {{ margin-right: 16px; white-space: nowrap }}
textarea {{ width: 100%; box-sizing: border-box }}
footer {{ position: sticky; bottom: 0; background: Canvas; padding: 8px 0 }}
:root {{ color-scheme: light dark }}
</style></head><body>
<h1>看圖標註</h1>
<p>每一項照圖回答：圖裡有、圖裡沒有，或不算（看不出來）。清單沒寫到的東西，寫在下面的框，一行一樣。別的叫法用 | 隔開，要在同一句出現的用 &amp; 連起來。</p>
<p>標完按「下載 truth.json」，把檔案放進這個網頁的資料夾。</p>
{sections}
<footer>還沒標的圖：<b id="left"></b> <button id="save" type="button">下載 truth.json</button></footer>
<script>{script}</script>
</body></html>
"""


def page(folder):
    """The labelling page for the pictures that are there."""
    sections = []
    for file, about, words, candidates in PICTURES:
        if not (folder / file).is_file():
            continue
        rows = ''.join(f'<fieldset data-names="{html.escape(names)}"><span>{html.escape(said)}　</span>'
                       + ''.join(f'<label><input type="radio" name="{file}-{n}" value="{value}"{" checked" if not value else ""}> {shown}</label>' for value, shown in (('there', '有'), ('not', '沒有'), ('', '不算')))
                       + '</fieldset>' for n, (said, names) in enumerate(candidates))
        sections.append(f'<section data-name="{file}"><img src="{file}" alt="{file}"><div class="marks"><h2>{file}　{about}</h2><p>要畫的是：{html.escape(words)}</p>{rows}'
                        '<p>還有這些（圖裡有）<textarea name="more" rows="2"></textarea></p><p>沒有這些（描述容易亂寫的）<textarea name="gone" rows="2"></textarea></p></div></section>')
    (folder / 'label.html').write_text(PAGE.format(sections='\n'.join(sections), script=SCRIPT), 'utf-8')


def free():
    with socket.socket() as one:
        one.bind(('127.0.0.1', 0))
        return one.getsockname()[1]


def settings_of(args, home):
    """A settings file of its own for this run, from the one of the test workbench. Its relative paths start beside it."""
    source = args.settings.resolve()
    said = json.loads(source.read_text('utf-8-sig'))
    at = lambda value: str(source.parent / Path(os.path.expandvars(value)).expanduser())
    settings = {key: said[key] for key in ('models', 'turbo_lora', 'gpu_admission_mib') if key in said}
    settings |= {key: at(said[key]) for key in ('comfy_output', 'comfy_input', 'gpu_lease_dir') if said.get(key)}
    settings |= {'environment': 'look-back', 'comfy_dir': at(said.get('comfy_dir') or 'ComfyUI'), 'comfy_url': args.comfy, 'data_dir': str(home / 'data'), 'board_port': free(),
                 'ollama_url': f'http://127.0.0.1:{free()}', 'basalt_url': f'http://127.0.0.1:{free()}', 'other_ollama_url': '', 'ollama_autostart': False, 'tailscale_exe': str(home / 'no-tailscale.exe')}
    path = home / 'settings.json'
    path.write_text(json.dumps(settings), 'utf-8')
    return path


def draw(args, folder, wanted, home):
    os.environ['NOCTQ_CONFIG'] = str(settings_of(args, home))  # Before the program is loaded, which reads it once.
    sys.path.insert(0, str(ROOT / 'app'))
    import noctq_comfy
    import noctq_gpu
    import noctq_wide
    from noctq_config import CONFIG
    from noctq_lease import LeaseBusy
    try:
        noctq_comfy.api('/queue')
    except OSError as exc:
        raise SystemExit(f'{args.comfy} 沒有回應，測試版的 ComfyUI 要先開著：{exc}') from None
    noctq_gpu.keep_warm.set(lambda: 120)  # The models stay from one picture to the next.
    try:
        for number, (file, _, words, _) in enumerate(PICTURES):
            if file not in wanted or (folder / file).is_file():
                continue
            began = time.monotonic()
            while True:
                try:
                    made = noctq_wide.run(STYLE + words, args.preset, SEED + number, '1:1', turbo=bool(args.turbo and CONFIG.turbo_lora))
                    break
                except noctq_gpu.Away:
                    raise
                except (noctq_gpu.GpuAdmissionError, LeaseBusy) as exc:  # Somebody else has the card.
                    print(f'等顯示卡：{exc}', flush=True)
                    time.sleep(15)
            part = folder / (file + '.part')
            shutil.copyfile(made['image_path'], part)
            os.replace(part, folder / file)
            Path(made['image_path']).unlink(missing_ok=True)
            page(folder)
            print(f'{time.strftime("%H:%M:%S")} {file} {time.monotonic() - began:.0f} 秒', flush=True)
    finally:
        noctq_gpu.LEASE.cool()  # ComfyUI unloads, so that there is room for the model that reads the pictures.


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('folder', type=Path)
    parser.add_argument('--settings', type=Path, required=True)
    parser.add_argument('--comfy', required=True, help='http://127.0.0.1:PORT of the test ComfyUI')
    parser.add_argument('--preset', default='quality', choices=('draft', 'quality', 'ultra'))
    parser.add_argument('--turbo', action='store_true', help='the few steps, when the settings name a LoRA for them')
    parser.add_argument('--only', nargs='*', default=[], help='beginnings of file names, such as p03')
    args = parser.parse_args(argv)
    folder = args.folder.resolve()
    folder.mkdir(parents=True, exist_ok=True)
    wanted = {file for file, *_ in PICTURES if not args.only or file.startswith(tuple(args.only))}
    if any(not (folder / file).is_file() for file in wanted):
        with tempfile.TemporaryDirectory(prefix='noctq-draw-', ignore_cleanup_errors=True) as home:
            draw(args, folder, wanted, Path(home))
    page(folder)
    print(f'標註頁：{folder / "label.html"}')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    sys.stderr.reconfigure(encoding='utf-8')
    main(sys.argv[1:])
