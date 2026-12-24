"""Replay route for preview; check is lightweight, download always revalidates."""
import asyncio
import logging
import sqlite3
from aiohttp import web
from noctq_phone import phone
from noctq_roi_replay import build, preflight

log=logging.getLogger('noctq-board')

def mount_replay(app, board, staged_root):
    lock=asyncio.Semaphore(1)
    async def replay(req):
        if (req.remote!='127.0.0.1' or req.headers.get('Origin')!=phone.origin(req)
            or req.headers.get('Sec-Fetch-Site')!='same-origin' or req.headers.get('X-NoctQ-Replay')!='1'):
            return board.error(403,'僅允許本機工作台同源請求。')
        if set(req.query)-{'check'} or req.query.get('check') not in (None,'1'):
            return board.error(400,'不支援的請求。')
        jid=req.match_info['jid'];job=board.get(jid) if board.ID.fullmatch(jid) else None
        if not job or job.get('archived_at') or not board.result_file(job):
            return board.error(404,'找不到可用封裝。')
        try:
            if req.query.get('check')=='1':
                await asyncio.to_thread(preflight,board.DB,jid,board.INBOX,board.OUT,staged_root)
                if board.get(jid)!=job:return board.error(404,'找不到可用封裝。')
                return web.json_response({'available':True,'verified':False})
            if lock.locked():return board.error(429,'另一個封裝正在驗證，請稍後重試。')
            async with lock:
                _,data=await asyncio.to_thread(build,board.DB,jid,board.INBOX,board.OUT,staged_root)
            if board.get(jid)!=job:return board.error(404,'找不到可用封裝。')
        except (ValueError,OSError,KeyError,TypeError,IndexError,sqlite3.Error) as exc:
            if str(exc).startswith('Unsupported'):return board.error(404,'只有單張大圖的局部改圖可以匯出回放封裝。')
            log.warning('Replay package rejected for %s: %s',jid,exc)
            return board.error(404,'找不到可用封裝：檔案缺少或已變更，詳細原因在 log。')
        return web.Response(body=data,content_type='application/zip',headers={
            'Content-Disposition':f'attachment; filename="noctq-{jid}-replay.zip"'})
    app.router.add_post('/api/jobs/{jid}/replay-package',replay,name='replay-package')
