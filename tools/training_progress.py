"""How far the training of a workbench on this computer is, and what it is set to. Nothing else: no name, no picture, no words.

    python tools/training_progress.py PORT [stop|go] [--json]

stop ends the run. go takes the last one up again where it was, and begins nothing else.
It asks one address, /api/training-progress. That answers with numbers and with words out of fixed lists. A workbench without it cannot be asked."""
import json
import sys
import time
import urllib.error
import urllib.request

STEPS = {'describe': '寫描述', 'check': '檢查描述', 'cut': '去背', 'train': '訓練', 'try': '試畫'}
PHASES = {'ready': '準備中', 'train': '訓練中', 'try': '試畫中'}
WHY = {'still': '現在沒有在跑。', 'going': '已經在跑，或正在停止。', 'nothing': '沒有可以接著做的訓練。', 'done': '上次已經做完。', 'changed': '圖片、描述或設定改過了，要由本人重新開始。', 'failed': '沒有成功，原因在工作台的紀錄。'}
THINKS = {'off': '不思考', 'on': '思考', 'minimal': '思考：最低', 'low': '思考：低', 'medium': '思考：中', 'high': '思考：高', 'xhigh': '思考：很高', 'max': '思考：最高'}


def ask(port, do=None):
    direct, address = urllib.request.build_opener(urllib.request.ProxyHandler({})), f'http://127.0.0.1:{port}'
    body, about = (json.dumps({'do': do}).encode(), {'Content-Type': 'application/json', 'X-NoctQ-Board': '1', 'Origin': address}) if do else (None, {})
    with direct.open(urllib.request.Request(address + '/api/training-progress', body, about), timeout=30 if do else 10) as answer:
        return json.load(answer)


def long(seconds):
    minutes = max(1, round(seconds / 60))
    return f'{minutes} 分鐘' if minutes < 60 else f'{minutes // 60} 小時 {minutes % 60} 分'


def told(now):
    """One line for a person."""
    if not now.get('step'):
        return '沒有訓練的紀錄。'
    what = STEPS.get(now['step'], now['step'])
    done = f"第 {now['done']} / {now['total']} " + ('步' if now['step'] == 'train' and now.get('phase') != 'try' else '張') if now.get('total') else ''
    loss = f"誤差 {now['loss'][1]:.3f}（第 {now['loss'][0]} 步）" if now.get('loss') and None not in now['loss'] else ''
    if not now['going']:
        how = '沒有完成' if now['failed'] else '已停止' if now['stopped'] else '做完了' if now['ended'] else '中斷了'
        return ' · '.join(filter(None, [what + how, '' if how == '做完了' else done, loss]))  # The last number counts from the picture before: 第 19 / 20 張 of a run that is through.
    left = now['left'] + (now.get('after') or 0) if now.get('left') is not None else None
    end = f"還要約 {long(left)}，預計 {time.strftime('%H:%M', time.localtime(time.time() + left))} 完成" if left is not None else ''
    return ' · '.join(filter(None, [PHASES.get(now.get('phase'), what + '進行中'), done, loss, f"已經 {long(now['elapsed'])}" if now.get('elapsed') else '', end]))


def made_with(now):
    """The settings in lines for a person. '' for a workbench that does not tell them yet."""
    said = now.get('settings') or {}
    who = lambda what, model, thought: f"{what}：{str(said[model]).partition(':')[2] or said[model]}（{THINKS.get(said.get(thought), said.get(thought))}）" if said.get(model) else ''
    rest = {k: v for k, v in said.items() if k not in ('描述模型', '描述思考', '檢查模型', '檢查思考')}
    plain = lambda v: '是' if v is True else '否' if v is False else '、'.join(v) or '沒有' if isinstance(v, list) else v
    return '\n'.join(filter(None, [who('寫描述', '描述模型', '描述思考'), who('檢查與合成', '檢查模型', '檢查思考'), ' · '.join(f'{k} {plain(v)}' for k, v in rest.items())]))


def main(args):
    ports, do = [a for a in args if a.isdigit()], [a for a in args if a in ('stop', 'go')]
    if len(ports) != 1 or len(do) > 1 or set(args) - {*ports, *do, '--json'}:
        print(__doc__)
        return 2
    try:
        now = ask(ports[0], *do)
    except urllib.error.HTTPError as exc:
        print('這個工作台還沒有進度接口，更新之後才能查。' if exc.code == 404 else '這個工作台還不能從這裡停止或接著做，更新之後才可以。' if exc.code == 405 else f'工作台拒絕了這個查詢：{exc.code}')
        return 1
    except (OSError, ValueError):
        print(f'連不上 {ports[0]} 的工作台。')
        return 1
    if '--json' in args:
        print(json.dumps(now, ensure_ascii=False))
    else:
        if do:
            print({'stop': '已請它停止。做到一半的會留著。', 'go': '接著做了。'}[do[0]] if now['did'] else WHY.get(now['why'], now['why']))
        print('\n'.join(filter(None, [told(now), made_with(now)])))
    return 0 if not do or now['did'] else 1


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    sys.exit(main(sys.argv[1:]))
