#!/usr/bin/env python3
"""Build the n8n workflow of the hotel phone agent.

    build_workflow.py repo                               src/*.js -> v1_hotel_phone_agent.json (sanitized copy in this folder)
    build_workflow.py check                              fails when that JSON is not the one src/*.js produces
    build_workflow.py import BOOKING_EXPORT.json NEW.json file to import in n8n

`import` copies the SMTP credential, the sender, the address of the hotel and the error workflow from the production export of
"v4/Public Booking Engine (B2C)". The Crypto credential (Retell key) is chosen by hand in n8n. No value is ever printed.
"""
import json
import os
import sys
import uuid

HERE = os.path.dirname(os.path.abspath(__file__))
REPO_JSON = os.path.join(HERE, 'v1_hotel_phone_agent.json')
NAME = 'v1/Hotel Phone Agent (Retell)'
CHECK = "$('Check & Route').first().json"


def stable_id(text):
    return str(uuid.uuid5(uuid.NAMESPACE_URL, 'hotel-phone-agent/' + text))


def code(name):
    with open(os.path.join(HERE, 'src', name), encoding='utf-8') as f:
        return {'jsCode': f.read().rstrip('\n')}


def esc(expression):
    """An expression whose value goes into HTML: callers dictate it."""
    return ("{{ String(" + expression + " ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') || 'No disponible' }}")


def row(label, value):
    return f'    <li><strong>{label}:</strong> {value}</li>\n'


MESSAGE_HTML = (
    '=<div style="font-family: sans-serif; color: #333;">\n  <h2>Recado tomado por el asistente telefónico</h2>\n  <ul>\n'
    + row('Nombre', esc(f'{CHECK}.name')) + row('Teléfono para devolver la llamada', esc(f'{CHECK}.phone'))
    + row('Motivo', esc(f'{CHECK}.reason')) + row('Llamó desde', esc(f'{CHECK}.from_number'))
    + '  </ul>\n  <p>Los datos los dictó quien llamó y nadie los ha comprobado. No des información de huéspedes ni deposites dinero con base en este recado.</p>\n</div>')
SUMMARY_HTML = (
    '=<div style="font-family: sans-serif; color: #333;">\n  <h2>Llamada atendida por el asistente telefónico</h2>\n  <ul>\n'
    + row('Alerta', esc(f"({CHECK}.alert || 'sin clasificar')")) + row('Llamó desde', esc(f'{CHECK}.from_number'))
    + row('Hora', "{{ $json.started_at ? DateTime.fromMillis($json.started_at).setZone('America/Mexico_City').toFormat('dd/MM/yyyy HH:mm') : 'No disponible' }}")
    + row('Duración', '{{ Math.floor($json.seconds / 60) }} min {{ $json.seconds % 60 }} s') + row('Terminó por', esc(f'{CHECK}.ended_by'))
    + row('Llamada', esc(f'{CHECK}.call_id'))
    + '  </ul>\n  <p>' + esc(f'{CHECK}.summary') + '</p>\n  <p>Resumen automático: puede tener errores.</p>\n</div>')


def email(subject, html):
    return {'fromEmail': 'REPLACE_ME@example.invalid', 'toEmail': "={{ $('Site Config').first().json.notify_email }}",
            'subject': subject, 'html': html, 'options': {'appendAttribution': False}}


def rule(route):
    return {'conditions': {'options': {'version': 3, 'leftValue': '', 'caseSensitive': True, 'typeValidation': 'strict'}, 'combinator': 'and',
                           'conditions': [{'id': stable_id('rule/' + route), 'leftValue': '={{ $json.route }}', 'rightValue': route,
                                           'operator': {'type': 'string', 'operation': 'equals'}}]},
            'renameOutput': True, 'outputKey': route}


def assignment(name, value):
    return {'id': stable_id('config/' + name), 'name': name, 'type': 'string', 'value': value}


def respond():
    return {'respondWith': 'json', 'responseBody': '={{ JSON.stringify($json.reply) }}', 'options': {'responseCode': '={{ $json.http_status }}'}}


SMTP = {'smtp': {'id': 'REPLACE_ME', 'name': 'SMTP account'}}
# name, type, version, position, parameters, other fields
NODES = [
    ('Retell Webhook', 'webhook', 2.1, (0, 0), {'httpMethod': 'POST', 'path': 'public/phone-agent', 'responseMode': 'responseNode', 'options': {'rawBody': True}}, {'webhookId': stable_id('webhook')}),
    ('Read Request', 'code', 2, (200, 0), code('read_request.js'), {}),
    ('Site Config', 'set', 3.4, (400, 0), {'assignments': {'assignments': [
        assignment('notify_email', 'REPLACE_ME@example.invalid'),
        assignment('availability_url', 'https://n8n.hosting3m.com/webhook/public/availability')]}, 'includeOtherFields': True, 'options': {}}, {}),
    ('Compute Signature', 'crypto', 2, (600, 0), {'action': 'hmac', 'type': 'SHA256', 'value': '={{ $json.signed_value }}', 'dataPropertyName': 'expected', 'encoding': 'hex'},
     {'credentials': {'crypto': {'id': 'REPLACE_ME', 'name': 'Retell webhook key'}}}),
    ('Check & Route', 'code', 2, (800, 0), code('check_and_route.js'), {}),
    ('Route', 'switch', 3.4, (1000, 0), {'rules': {'values': [rule(r) for r in ('reply', 'availability', 'message', 'summary')]}, 'options': {}}, {}),
    ('Respond', 'respondToWebhook', 1.5, (1700, -200), respond(), {}),
    ('Ask Availability', 'httpRequest', 4.4, (1250, -50), {'method': 'POST', 'url': "={{ $('Site Config').first().json.availability_url }}", 'sendBody': True, 'specifyBody': 'json',
        'jsonBody': '={{ JSON.stringify({ checkin: $json.checkin, checkout: $json.checkout }) }}', 'options': {'timeout': 6000}}, {'onError': 'continueRegularOutput', 'alwaysOutputData': True}),
    ('Availability Reply', 'code', 2, (1470, -50), code('availability_reply.js'), {}),
    ('Email Message', 'emailSend', 2.1, (1250, 150), email(f"={{{{ {CHECK}.urgent ? '🔴 Recado URGENTE' : '📞 Recado' }}}} por teléfono: {{{{ {CHECK}.name }}}}", MESSAGE_HTML),
     {'onError': 'continueRegularOutput', 'credentials': SMTP}),
    ('Message Reply', 'code', 2, (1470, 150), code('message_reply.js'), {}),
    ('Respond Event', 'respondToWebhook', 1.5, (1250, 350), respond(), {}),
    ('Skip Duplicates', 'code', 2, (1470, 350), code('skip_duplicates.js'), {}),
    ('Email Summary', 'emailSend', 2.1, (1700, 350), email("={{ $json.alert && $json.alert !== 'ninguna' ? '⚠️ ALERTA (' + $json.alert + ') en llamada' : '📞 Llamada atendida' }} de {{ $json.from_number || 'número desconocido' }}", SUMMARY_HTML),
     {'retryOnFail': True, 'maxTries': 3, 'waitBetweenTries': 5000, 'credentials': SMTP}),
]
LINKS = {
    'Retell Webhook': [['Read Request']], 'Read Request': [['Site Config']], 'Site Config': [['Compute Signature']], 'Compute Signature': [['Check & Route']],
    'Check & Route': [['Route']], 'Route': [['Respond'], ['Ask Availability'], ['Email Message'], ['Respond Event']],
    'Ask Availability': [['Availability Reply']], 'Availability Reply': [['Respond']], 'Email Message': [['Message Reply']], 'Message Reply': [['Respond']],
    'Respond Event': [['Skip Duplicates']], 'Skip Duplicates': [['Email Summary']],
}


def workflow():
    return {
        'name': NAME,
        'nodes': [{'id': stable_id(name), 'name': name, 'type': 'n8n-nodes-base.' + kind, 'typeVersion': version, 'position': list(position), 'parameters': params, **more}
                  for name, kind, version, position, params, more in NODES],
        'connections': {source: {'main': [[{'node': target, 'type': 'main', 'index': 0} for target in output] for output in outputs]} for source, outputs in LINKS.items()},
        'active': False,
        # Successful runs are not stored: they hold names, phone numbers and the transcript of the call.
        'settings': {'executionOrder': 'v1', 'errorWorkflow': 'REPLACE_ME', 'callerPolicy': 'workflowsFromSameOwner', 'availableInMCP': False,
                     'saveDataSuccessExecution': 'none', 'saveManualExecutions': False},
    }


def dump(data):
    return json.dumps(data, ensure_ascii=False, indent=2) + '\n'


def build_import(booking_path, new_path):
    with open(os.path.expanduser(booking_path), encoding='utf-8') as f:
        booking = json.load(f)
    source = {n['name']: n for n in booking['nodes']}
    try:
        sender = source['Send Email']
        smtp, from_email = sender['credentials'], sender['parameters']['fromEmail']
        notify = next(a['value'] for a in source['Site Config']['parameters']['assignments']['assignments'] if a['name'] == 'notify_email')
        error_workflow = booking['settings']['errorWorkflow']
    except (KeyError, StopIteration):
        sys.exit('ALTO: ese archivo no es el export de producción de "v4/Public Booking Engine (B2C)", o le falta el correo del hotel.')
    if 'REPLACE_ME' in json.dumps([smtp, from_email, notify, error_workflow]):
        sys.exit('ALTO: ese archivo es la copia del repositorio. Descárgalo desde n8n.')
    result = workflow()
    result['settings']['errorWorkflow'] = error_workflow
    for node in result['nodes']:
        if node['type'].endswith('.emailSend'):
            node['credentials'], node['parameters']['fromEmail'] = smtp, from_email
        if node['name'] == 'Site Config':
            node['parameters']['assignments']['assignments'][0]['value'] = notify
        if node['name'] == 'Compute Signature':
            del node['credentials']
    fd = os.open(os.path.expanduser(new_path), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w', encoding='utf-8') as f:
        f.write(dump(result))
    print(f'Listo: {len(result["nodes"])} nodos. Falta elegir en n8n la credencial del nodo Compute Signature.')


if __name__ == '__main__':
    if sys.argv[1:] == ['repo']:
        with open(REPO_JSON, 'w', encoding='utf-8') as f:
            f.write(dump(workflow()))
    elif sys.argv[1:] == ['check']:
        with open(REPO_JSON, encoding='utf-8') as f:
            sys.exit(0 if f.read() == dump(workflow()) else 'v1_hotel_phone_agent.json is stale: run build_workflow.py repo')
    elif len(sys.argv) == 4 and sys.argv[1] == 'import':
        build_import(*sys.argv[2:])
    else:
        sys.exit(__doc__)
