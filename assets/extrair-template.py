# -*- coding: utf-8 -*-
"""
Regera assets/template.json a partir do modelo.html.

Extrai o CSS e as seções institucionais da OCI (com as imagens base64 embutidas),
parametrizando cliente/data por placeholders __CLIENTE__, __CLIENTE_UP__, etc.

Uso (na raiz do projeto):  python assets/extrair-template.py
"""
import base64
import io
import json
import os
import re

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODELO = os.path.join(RAIZ, 'modelo.html')
SAIDA = os.path.join(RAIZ, 'assets', 'template.json')

# Seções institucionais, na ordem em que aparecem na apresentação.
ORDEM = [
    's_cloud_arch', 's_oci', 's_regioes', 's_plataformas', 's_multicloud',
    's_fault', 's_fault_dur', 's_cloudadvisor', 's_compliance', 's_cloudguard',
    's_ai', 's_ccm_exp', 's_dblic', 's_dbhost',
]


def main():
    h = io.open(MODELO, encoding='utf-8').read()

    css = h[h.find('<style>'):h.find('</head>')]

    pos = {m.group(1): m.start() for m in re.finditer(r'<section id="([^"]+)"', h)}
    ids = sorted(pos, key=lambda k: pos[k])

    def secao(sid):
        i = ids.index(sid)
        fim = pos[ids[i + 1]] if i + 1 < len(ids) else len(h)
        return h[pos[sid]:fim].strip()

    faltando = [s for s in ORDEM if s not in pos]
    if faltando:
        raise SystemExit('Seções ausentes no modelo.html: %s' % ', '.join(faltando))

    partes = {sid: secao(sid) for sid in ORDEM}

    # logo CCM, reaproveitado na sidebar e na capa
    logo = re.search(r'src="(data:image/[^"]+)"', secao('s0')).group(1)

    # favicon embutido como data URI: o HTML exportado precisa continuar
    # autocontido, então um caminho relativo a public/ não serviria.
    favicon = ''
    fav_path = os.path.join(RAIZ, 'public', 'favicon.ico')
    if os.path.exists(fav_path):
        with open(fav_path, 'rb') as f:
            bruto = f.read()
        # o arquivo tem extensão .ico mas o conteúdo costuma ser PNG;
        # declarar o tipo real evita que o navegador descarte o ícone
        tipo = 'image/png' if bruto[:1] == bytes([137]) else 'image/x-icon'
        favicon = 'data:%s;base64,%s' % (tipo, base64.b64encode(bruto).decode('ascii'))

    partes['s0'] = (
        '<section id="s0" class="slide dark"><div class="cover">'
        '<img src="__LOGO__" alt="CCM Tecnologia" style="height:auto;max-height:34px;'
        'max-width:190px;width:auto;display:block;object-fit:contain;margin:64px 72px 0;">'
        '<div class="pad" style="padding-top:40px;padding-bottom:40px;">'
        '<div class="eyebrow">Escopo Técnico — Oracle Cloud Infrastructure</div>'
        '<h1>__CLIENTE__</h1>'
        '<p class="lead" style="margin-top:14px;">__SUBTITULO__</p></div>'
        '<div class="foot"><span>__CLIENTE_UP__&nbsp;&nbsp;|&nbsp;&nbsp;ESCOPO TÉCNICO</span>'
        '<span>__DATA__</span></div></div></section>'
    )

    partes['s_sec_cloud'] = secao('s_sec_cloud').replace('Grupo Nicola', '__CLIENTE__')

    partes['s_sec_amb'] = (
        '<section id="s_sec_amb" class="slide dark">'
        '<div class="pad" style="padding-top:80px;padding-bottom:80px;">'
        '<div class="eyebrow">Seção 02</div>'
        '<h1 style="font-size:44px;">Ambiente __CLIENTE__</h1>'
        '<p class="lead" style="margin-top:14px;">__AMB_LEAD__</p>'
        '</div><div class="foot"><span>__CLIENTE_UP__&nbsp;&nbsp;|&nbsp;&nbsp;AMBIENTE</span>'
        '<span>02</span></div></section>'
    )

    # rodapés e títulos das seções fixas passam a usar o cliente do formulário
    for k in ORDEM:
        partes[k] = partes[k].replace('Grupo Nicola', '__CLIENTE__') \
                             .replace('GRUPO NICOLA', '__CLIENTE_UP__')

    with io.open(SAIDA, 'w', encoding='utf-8') as f:
        json.dump({'css': css, 'logo': logo, 'favicon': favicon,
                   'order': ORDEM, 'sections': partes},
                  f, ensure_ascii=False)

    print('template.json regerado: %.1f MB, %d seções'
          % (os.path.getsize(SAIDA) / 1024.0 / 1024.0, len(partes)))


if __name__ == '__main__':
    main()
