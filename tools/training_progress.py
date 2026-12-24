"""How far the training of a workbench on this computer is. Nothing else: no name, no picture, no words.

    python tools/training_progress.py PORT [--json]

It asks one address, /api/training-progress, and that answers with numbers only. A workbench without it cannot be asked."""
import json
import sys
import time
import urllib.error
import urllib.request

STEPS = {'describe': '寫描述', 'check': '檢查描述', 'cut': '去背', 'train': '訓練', 'try': '試畫'}
PHASES = {'ready': '準備中', 'train': '訓練中', 'try': '試畫中'}


def ask(port):
    direct = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with direct.open(f'http://127.0.0.1:{port}/api/training-progress', timeout=10) as answer:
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


def main(args):
    ports = [a for a in args if a.isdigit()]
    if len(ports) != 1 or set(args) - {*ports, '--json'}:
        print(__doc__)
        return 2
    try:
        now = ask(ports[0])
    except urllib.error.HTTPError as exc:
        print('這個工作台還沒有進度接口，更新之後才能查。' if exc.code == 404 else f'工作台拒絕了這個查詢：{exc.code}')
        return 1
    except (OSError, ValueError):
        print(f'連不上 {ports[0]} 的工作台。')
        return 1
    print(json.dumps(now, ensure_ascii=False) if '--json' in args else told(now))
    return 0


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    sys.exit(main(sys.argv[1:]))
