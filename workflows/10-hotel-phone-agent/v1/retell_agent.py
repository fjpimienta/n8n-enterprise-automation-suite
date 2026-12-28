#!/usr/bin/env python3
"""Create and update the phone agent of the hotel in Retell AI from agent_config.json and agent_prompt.md.

    retell_agent.py voices                                 voices that say they speak Spanish
    retell_agent.py create VOICE_ID WEBHOOK_URL [--keep-test-calls]
    retell_agent.py update AGENT_ID WEBHOOK_URL [--keep-test-calls]   writes a draft (published versions never change)
    retell_agent.py publish AGENT_ID                       the phone number starts to use the draft

The API key is asked for on the terminal and never written to a file. --keep-test-calls keeps audio and transcript in Retell for
7 days: only for the calls the team makes to test. Without it Retell keeps neither.
"""
import getpass
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
API = os.environ.get('RETELL_API_URL', 'https://api.retellai.com')


def request(key, method, path, body=None):
    req = urllib.request.Request(API + path, method=method, data=None if body is None else json.dumps(body).encode(),
                                 headers={'Authorization': f'Bearer {key}', 'Content-Type': 'application/json', 'User-Agent': 'hotel-phone-agent/1'})
    try:
        with urllib.request.urlopen(req, timeout=60) as response:
            raw = response.read()
            return json.loads(raw) if raw else None
    except urllib.error.HTTPError as error:
        sys.exit(f'ALTO: Retell respondió {error.code} en {method} {path}: {error.read().decode(errors="replace")[:500]}')
    except urllib.error.URLError as error:
        sys.exit(f'ALTO: no hay conexión con Retell: {error.reason}')


def load(webhook_url, keep_test_calls):
    if not re.fullmatch(r'https://[^\s/]+/webhook/public/phone-agent', webhook_url):
        sys.exit('ALTO: la dirección debe ser https://<n8n>/webhook/public/phone-agent')
    with open(os.path.join(HERE, 'agent_config.json'), encoding='utf-8') as f:
        config = json.loads(f.read().replace('"WEBHOOK_URL"', json.dumps(webhook_url)))
    with open(os.path.join(HERE, 'agent_prompt.md'), encoding='utf-8') as f:
        config['llm']['general_prompt'] = f.read()
    # Always sent, so that an update without the flag switches the storage off again.
    config['agent']['data_storage_setting'] = 'everything' if keep_test_calls else 'basic_attributes_only'
    config['agent']['data_storage_retention_days'] = 7
    return config


def voices(key):
    for voice in request(key, 'GET', '/list-voices'):
        accent = voice.get('accent') or ''
        if re.search(r'spanish|mexic|latin', accent + voice['voice_name'], re.I):
            print('\t'.join([voice['voice_id'], voice['voice_name'], voice['gender'], accent, voice['provider'], voice.get('preview_audio_url') or '']))


def create(key, voice_id, config):
    llm = request(key, 'POST', '/create-retell-llm', config['llm'])
    agent = request(key, 'POST', '/create-agent', {**config['agent'], 'voice_id': voice_id, 'response_engine': {'type': 'retell-llm', 'llm_id': llm['llm_id']}})
    print(f'Listo: agente {agent["agent_id"]}, versión {agent["version"]} (borrador).')


def latest(key, agent_id):
    return request(key, 'GET', '/get-agent/' + urllib.parse.quote(agent_id, safe=''))


def update(key, agent_id, config):
    agent, quoted = latest(key, agent_id), urllib.parse.quote(agent_id, safe='')
    if agent.get('is_published'):
        agent = request(key, 'POST', f'/create-agent-version/{quoted}', {'base_version': agent['version']})
    engine, version = agent['response_engine'], agent['version']
    request(key, 'PATCH', f'/update-retell-llm/{engine["llm_id"]}?version={engine.get("version", version)}', config['llm'])
    request(key, 'PATCH', f'/update-agent/{quoted}?version={version}', config['agent'])
    print(f'Listo: borrador {version} actualizado. Pruébalo y después publícalo.')


def publish(key, agent_id):
    agent = latest(key, agent_id)
    if agent.get('is_published'):
        sys.exit('No hay borrador: la última versión ya está publicada.')
    request(key, 'POST', '/publish-agent-version/' + urllib.parse.quote(agent_id, safe=''), {'version': agent['version']})
    print(f'Listo: versión {agent["version"]} publicada.')


def main(argv):
    keep = '--keep-test-calls' in argv
    args = [a for a in argv if a != '--keep-test-calls']
    if (args[:1], len(args)) not in ((['voices'], 1), (['create'], 3), (['update'], 3), (['publish'], 2)):
        sys.exit(__doc__)
    config = load(args[2], keep) if args[0] in ('create', 'update') else None
    key = getpass.getpass('Llave de Retell (no se ve al escribir): ').strip()
    if args[0] == 'voices':
        voices(key)
    elif args[0] == 'create':
        create(key, args[1], config)
    elif args[0] == 'update':
        update(key, args[1], config)
    else:
        publish(key, args[1])


if __name__ == '__main__':
    main(sys.argv[1:])
