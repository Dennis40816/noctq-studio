"""Turn an API graph into a canvas, so that the ComfyUI page can open a job that waits or runs.

ComfyUI runs the API graph, but its page opens only the canvas format. That one also has positions, slots and links.
The page reads the values of a node by their place in a list. The order of that list comes from the ComfyUI that runs
(/object_info), so an update of ComfyUI cannot put a value in the wrong field.
"""
WIDGETS = ('INT', 'FLOAT', 'STRING', 'BOOLEAN', 'COMBO', 'COMFY_DYNAMICCOMBO_V3')
WIDTH, WIDE, GAP, TITLE = 270, 400, 100, 30


def slot_names(template):
    """The names of the slots of an input that grows, such as the pictures of an encoder. ComfyUI lists them, or says how they begin and how many there can be."""
    return list(template['names']) if 'names' in template else [f"{template['prefix']}{n}" for n in range(template['max'])]


def _fields(spec, given, order=None, prefix=''):
    """Every input in the order of the page, as (name, type, options, is a widget)."""
    for group in ('required', 'optional'):
        for name in (order or spec).get(group) or ():
            kind, options = (*spec[group][name], {})[:2]
            name = prefix + name
            if isinstance(kind, list):
                kind, options = 'COMBO', {'options': kind, **options}
            if kind == 'COMFY_AUTOGROW_V3':
                # The page shows the slots in use and an empty one behind them.
                inner = options['template']['input']
                item = next(iter({**inner.get('required', {}), **inner.get('optional', {})}.values()))[0]
                slots = [f'{name}.{n}' for n in slot_names(options['template'])]
                used = max((i for i, slot in enumerate(slots, 1) if slot in given), default=0)
                yield from ((slot, item, {'optional': True}, False) for slot in slots[:used + 1])
                continue
            yield name, kind, {**options, 'optional': group == 'optional'}, kind in WIDGETS and not options.get('forceInput')
            if kind == 'COMFY_DYNAMICCOMBO_V3':
                # The choice decides which fields follow.
                chosen = next((o for o in options['options'] if o['key'] == given.get(name)), options['options'][0])
                yield from _fields(chosen['inputs'], given, prefix=name + '.')


def _default(kind, options):
    if 'default' in options:
        return options['default']
    if options.get('options'):
        first = options['options'][0]
        return first['key'] if isinstance(first, dict) else first
    return {'STRING': '', 'BOOLEAN': False}.get(kind, 0)


def _is_link(value):
    return isinstance(value, list) and len(value) == 2 and isinstance(value[0], str)


def _ident(key):
    return int(key) if key.isdecimal() else key


def _depths(graph):
    """How many steps come before each node, on the longest way."""
    found = {}

    def depth(key):
        if key not in found:
            found[key] = max((depth(v[0]) + 1 for v in graph[key]['inputs'].values() if _is_link(v)), default=0)
        return found[key]
    for key in graph:
        depth(key)
    return found


def canvas(graph, about, ident):
    """about: what /object_info says about each class_type. ident: a UUID, which the page uses to tell workflows apart."""
    depths, links, nodes = _depths(graph), [], {}
    for key in sorted(graph, key=depths.__getitem__):  # Every node comes after the ones it reads from.
        kind, given, info = graph[key]['class_type'], graph[key]['inputs'], about[graph[key]['class_type']]
        sockets, widgets, values, tall, wide = [], [], [], 0, False
        for name, slot, options, widget in _fields(info['input'], given, info.get('input_order')):
            entry = {'name': name, 'type': slot, 'link': None, **({'shape': 7} if options['optional'] else {})}
            value = given.get(name)
            if widget:
                entry['widget'] = {'name': name}
                values.append(_default(slot, options) if _is_link(value) or name not in given else value)
                if options.get('control_after_generate', slot == 'INT' and name in ('seed', 'noise_seed')):
                    values.append('fixed')  # The page can draw a new seed after each run. The seed of this picture stays.
                wide = wide or bool(options.get('multiline'))
                tall += 100 * bool(options.get('multiline')) + 220 * bool(options.get('image_upload'))
            (widgets if widget else sockets).append((entry, value))
        inputs = [entry for entry, _ in sockets + widgets]
        for at, (entry, value) in enumerate(sockets + widgets):
            if _is_link(value):
                source, output = nodes[value[0]], value[1]
                entry['link'] = len(links) + 1
                links.append([entry['link'], source['id'], output, _ident(key), at, source['outputs'][output]['type']])
                source['outputs'][output]['links'] = [*(source['outputs'][output]['links'] or []), entry['link']]
        outputs = [{'name': name, 'type': 'COMBO' if isinstance(slot, list) else slot, 'links': None}
                   for name, slot in zip(info['output_name'], info['output'])]
        height = 20 * max(len(sockets), len(outputs), 1) + 6 + (24 * len(values) + 8 if values else 0) + tall
        nodes[key] = {'id': _ident(key), 'type': kind, 'pos': [0, 0], 'size': [WIDE if wide else WIDTH, height + 220 * bool(info.get('output_node'))],
                      'flags': {}, 'order': len(nodes), 'mode': 0, 'inputs': inputs, 'outputs': outputs,
                      'properties': {'Node name for S&R': kind}, 'widgets_values': values}
    left = GAP
    for column in range(max(depths.values()) + 1):
        stack = [nodes[key] for key in graph if depths[key] == column]
        top = GAP + TITLE
        for item in stack:
            item['pos'] = [left, top]
            top += item['size'][1] + TITLE + GAP // 2
        left += max(item['size'][0] for item in stack) + GAP
    return {'id': ident, 'revision': 0, 'last_node_id': max((n['id'] for n in nodes.values() if isinstance(n['id'], int)), default=0),
            'last_link_id': len(links), 'nodes': list(nodes.values()), 'links': links, 'groups': [], 'config': {}, 'extra': {}, 'version': 0.4}
