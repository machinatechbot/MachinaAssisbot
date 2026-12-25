"""Lugares citados em manchetes em português, para acender no globo."""

from __future__ import annotations

import re

# nome mostrado | latitude | longitude | como aparece no texto (regex)
_PLACES = r"""
Washington|38.9|-77.0|EUA|Estados Unidos|Casa Branca|Trump|Washington|american[oa]s?
Nova York|40.7|-74.0|Nova York|Wall Street|Nasdaq
Los Angeles|34.0|-118.2|Califórnia|Los Angeles|Hollywood
Miami|25.8|-80.2|Flórida|Miami
Texas|31.0|-99.0|Texas
Canadá|45.4|-75.7|Canadá|canadenses?
México|19.4|-99.1|México|mexican[oa]s?
Cuba|23.1|-82.4|Cuba|Havana|cuban[oa]s?
Haiti|18.5|-72.3|Haiti|haitian[oa]s?
Trinidad e Tobago|10.7|-61.5|Trinidad e Tobago
Venezuela|10.5|-66.9|Venezuela|Caracas|Maduro|venezuelan[oa]s?
Colômbia|4.7|-74.1|Colômbia|Bogotá|colombian[oa]s?
Equador|-0.2|-78.5|Equador|equatorian[oa]s?
Peru|-12.0|-77.0|Peru|peruan[oa]s?
Bolívia|-16.5|-68.1|Bolívia|bolivian[oa]s?
Chile|-33.4|-70.7|Chile|chilen[oa]s?
Argentina|-34.6|-58.4|Argentina|Buenos Aires|Milei|argentin[oa]s?
Uruguai|-34.9|-56.2|Uruguai|uruguai[oa]s?
Paraguai|-25.3|-57.6|Paraguai|paraguai[oa]s?
São Paulo|-23.5|-46.6|São Paulo|SP|Ibovespa|B3|paulistas?
Rio de Janeiro|-22.9|-43.2|Rio de Janeiro|Petrobras|carioca
Ceará|-3.7|-38.5|Ceará|Fortaleza|cearenses?
Bahia|-12.9|-38.5|Bahia|Salvador
Pernambuco|-8.0|-34.9|Pernambuco|Recife
Amazônia|-3.1|-60.0|Amazônia|Amazonas|Manaus
Minas Gerais|-19.9|-43.9|Minas Gerais|Belo Horizonte
Rio Grande do Sul|-30.0|-51.2|Rio Grande do Sul|Porto Alegre
Brasília|-15.8|-47.9|Brasil|Brasília|Lula|STF|Banco Central|Senado|brasileir[oa]s?
Reino Unido|51.5|-0.1|Reino Unido|Londres|Inglaterra|britânic[oa]s?|ingles[ae]s
Irlanda|53.3|-6.3|Irlanda|irlandes(?:es|as?)?
Portugal|38.7|-9.1|Portugal|Lisboa|portugues(?:es|a|as)
Espanha|40.4|-3.7|Espanha|Madri|Barcelona|espanhol(?:a|as)?|espanhóis
França|48.9|2.4|França|Paris|Macron|franc[eê]s(?:es|as?)?
Bélgica|50.8|4.4|Bélgica|Bruxelas|União Europeia|UE|Otan|belgas?
Holanda|52.4|4.9|Holanda|Países Baixos|holandes(?:es|as?)?
Alemanha|52.5|13.4|Alemanha|Berlim|alem(?:ão|ã|ães|ãs)
Suíça|46.9|7.4|Suíça|Genebra|Davos|suíç[oa]s?
Áustria|48.2|16.4|Áustria|Viena
Itália|41.9|12.5|Itália|Roma|italian[oa]s?
Vaticano|41.9|12.4|Vaticano|Papa|papa
Grécia|38.0|23.7|Grécia|Atenas|greg[oa]s
Polônia|52.2|21.0|Polônia|Varsóvia|polones(?:es|as?)?
Hungria|47.5|19.0|Hungria|Budapeste
Sérvia|44.8|20.5|Sérvia|Belgrado
Romênia|44.4|26.1|Romênia
Suécia|59.3|18.1|Suécia|suec[oa]s?
Noruega|59.9|10.8|Noruega|norueg[ueê]+s
Dinamarca|55.7|12.6|Dinamarca|dinamarqu[eê]s
Groenlândia|64.2|-51.7|Groenlândia
Finlândia|60.2|24.9|Finlândia|finlandes(?:es|as?)?
Ucrânia|50.5|30.5|Ucrânia|Kiev|Zelensky|ucranian[oa]s?
Belarus|53.9|27.6|Belarus|Bielorrússia
Rússia|55.8|37.6|Rússia|Moscou|Kremlin|Putin|russ[oa]s?
Turquia|39.9|32.9|Turquia|Istambul|Erdogan|turc[oa]s?
Geórgia|41.7|44.8|Tbilisi
Israel|31.8|35.2|Israel|Jerusalém|Tel Aviv|Netanyahu|israelenses?
Gaza|31.4|34.4|Gaza|Hamas|palestin[oa]s?|Cisjordânia
Líbano|33.9|35.5|Líbano|Beirute|Hezbollah|libanes(?:es|as?)?
Síria|33.5|36.3|Síria|Damasco|síri[oa]s?
Iraque|33.3|44.4|Iraque|Bagdá|iraquian[oa]s?
Irã|35.7|51.4|Irã|Teerã|irani?an[oa]s?
Arábia Saudita|24.7|46.7|Arábia Saudita|Riad|saudit[oa]s?
Emirados Árabes|25.2|55.3|Emirados|Dubai|Abu Dhabi
Catar|25.3|51.5|Catar|Doha
Iêmen|15.4|44.2|Iêmen|houthis?
Egito|30.0|31.2|Egito|Cairo|egípci[oa]s?
Marrocos|34.0|-6.8|Marrocos|marroquin[oa]s?
Argélia|36.8|3.1|Argélia
Líbia|32.9|13.2|Líbia
Sudão|15.5|32.6|Sudão|sudanes(?:es|as?)?
Etiópia|9.0|38.7|Etiópia
Somália|2.0|45.3|Somália
Quênia|-1.3|36.8|Quênia|Nairóbi
Nigéria|9.1|7.4|Nigéria|Lagos|nigerian[oa]s?
Congo|-4.3|15.3|Congo|Kinshasa|congoles(?:es|as?)?
Angola|-8.8|13.2|Angola|Luanda|angolan[oa]s?
Moçambique|-26.0|32.6|Moçambique
África do Sul|-26.2|28.0|África do Sul|Joanesburgo|sul-african[oa]s?
Afeganistão|34.5|69.2|Afeganistão|Cabul|Talibã
Paquistão|33.7|73.1|Paquistão|paquistan[eê]s
Índia|28.6|77.2|Índia|Nova Délhi|Mumbai|Modi|indian[oa]s?
Bangladesh|23.8|90.4|Bangladesh
Nepal|27.7|85.3|Nepal|Everest
Sri Lanka|6.9|79.9|Sri Lanka
Mianmar|19.8|96.1|Mianmar|Myanmar
Tailândia|13.8|100.5|Tailândia|Bangcoc|tailandes(?:es|as?)?
Vietnã|21.0|105.8|Vietnã|vietnamitas?
Camboja|11.6|104.9|Camboja
Malásia|3.1|101.7|Malásia
Singapura|1.4|103.8|Singapura|Cingapura
Indonésia|-6.2|106.8|Indonésia|Jacarta|Bali
Filipinas|14.6|121.0|Filipinas|Manila|filipin[oa]s?
Hong Kong|22.3|114.2|Hong Kong
Taiwan|25.0|121.6|Taiwan|Taipei
China|39.9|116.4|China|Pequim|Xangai|Xi Jinping|chines(?:es|as?)|chinês
Coreia do Norte|39.0|125.8|Coreia do Norte|Kim Jong-un|norte-corean[oa]s?
Coreia do Sul|37.6|127.0|Coreia do Sul|Seul|Samsung|sul-corean[oa]s?
Japão|35.7|139.7|Japão|Tóquio|japones(?:es|as?)|japonês
Austrália|-33.9|151.2|Austrália|Sydney|Melbourne|australian[oa]s?
Nova Zelândia|-36.8|174.8|Nova Zelândia
Antártida|-77.0|0.0|Antártida|Antártica
"""

PLACES: list[tuple[str, float, float, re.Pattern[str]]] = []
for _line in _PLACES.strip().splitlines():
    _name, _lat, _lon, *_words = re.split(r"\|(?![^(]*\))", _line)
    _pattern = re.compile(rf"(?<![\w-])(?:{'|'.join(_words)})(?![\w-])")
    PLACES.append((_name, float(_lat), float(_lon), _pattern))


def locate(text: str) -> tuple[str, float, float] | None:
    """O primeiro lugar citado; em empate, o trecho mais longo ("Coreia do Sul")."""
    best = None
    for name, lat, lon, pattern in PLACES:
        if match := pattern.search(text):
            rank = (match.start(), match.start() - match.end())
            if best is None or rank < best[0]:
                best = (rank, (name, lat, lon))
    return best[1] if best else None
