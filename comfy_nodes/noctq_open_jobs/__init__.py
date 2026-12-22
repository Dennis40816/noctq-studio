"""Let the ComfyUI page open a job that waits or runs.

The page asks /api/jobs/{id} for the workflow. ComfyUI 0.49.0 gives it only for a finished job, so "Open as workflow" did
nothing for the others. This adds the same field from the queue. It adds no nodes and changes nothing else.
"""
import logging
import sys

NODE_CLASS_MAPPINGS = {}


def with_workflow(get_job):
    def look(job_id, running, queued, history):
        job = get_job(job_id, running, queued, history)
        if job and 'workflow' not in job:
            row = next((row for row in (*running, *queued) if row[1] == job_id), None)
            if row:
                job['workflow'] = {'prompt': row[2], 'extra_data': row[3]}
        return job
    return look


server = sys.modules.get('server')
if hasattr(server, 'get_job'):
    server.get_job = with_workflow(server.get_job)
elif server:
    logging.warning('Noct-Q: this ComfyUI finds its jobs in another way. Its page may not open a job that waits or runs.')
