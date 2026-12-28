# Boteco Sueca

A sueca de dupla numa mesa de boteco, para Android. Joga-se sozinho com três fregueses do bar ou online com até quatro pessoas, em português ou inglês. Irmã do Bluff Harbour e do Boteco Presidente: mesma estrutura, outro jogo.

**[Baixar o APK](https://github.com/VeigaPunk/boteco-sueca/releases/latest/download/boteco-sueca.apk)** (Android 8 ou mais novo). Toque no link no celular, abra o arquivo e permita instalar desta fonte.

*Sueca, the four-player partnership card game played in every Brazilian bar, for Android: solo with three regulars or online for up to four, in Portuguese and English. Tap the link above on your phone to download the APK.*

![Boteco Sueca](docs/showcase/card.png)

## iPhone e iPad

O mesmo jogo, na mesma mesa online, em `ios/` (iOS 16 ou mais novo). Não está na App Store: o arquivo `.ipa` se instala com SideStore, AltStore ou Sideloadly, que o assinam com o seu Apple ID. Com um Apple ID gratuito a assinatura vale 7 dias e o SideStore e o AltStore a renovam.

O GitHub Actions (`.github/workflows/ios.yml`) compila num Mac, confere o `.ipa` e joga uma mão inteira no simulador de iPhone; o arquivo sai no artefato `boteco-sueca-ipa`. Ainda não foi testado num iPhone de verdade. A música é Ogg Vorbis: iPhones com iOS antigo, sem suporte a esse formato, ficam só com os efeitos. Em segundo plano o iOS mantém uma mesa online por cerca de 30 segundos.

## Regras

- Quatro jogadores em duas duplas, parceiros frente a frente. Baralho de 40 cartas (sem 8, 9 e 10), dez para cada um. O jogo roda no sentido horário, como no Brasil.
- Força das cartas: Ás, 7, Rei, Valete, Dama, 6, 5, 4, 3, 2. Pontos: Ás 11, 7 vale 10, Rei 4, Valete 3, Dama 2. O baralho tem 120 pontos.
- A última carta de quem deu fica virada: o naipe dela é o trunfo.
- Quem abre a vaza joga o que quiser. Os outros têm de seguir o naipe. Quem não tem pode cortar com trunfo ou jogar outra carta.
- Leva a vaza o maior trunfo. Sem trunfo, a maior carta do naipe puxado. Quem leva abre a próxima.
- No fim da mão, a dupla com mais de 60 pontos marca 1 jogo. Com 91 ou mais é capote: 2 jogos. Com todas as vazas é bandeira: 4 jogos.
- Com 60 a 60 ninguém marca, e a mão seguinte vale um jogo a mais. A partida vai até 4 jogos.
- Regras da casa em "Montar a mesa": partida até 2, 4 ou 6 jogos, contagem dos pontos na lousa ou de cabeça, empate que acumula, três níveis de fregueses, jogar com um toque.

## Mesa online

Quem cria a mesa recebe um código de seis letras e números e manda o convite. Até quatro pessoas entram com o código. As cadeiras vazias ficam com os fregueses do bar, e o anfitrião escolhe as duplas. Quem cai da mesa é jogado pela casa e volta para o mesmo lugar.

## Código

| Onde | O quê |
| --- | --- |
| `logic.js` | Regras, fregueses do computador e o conselho do garçom. Puro e determinístico, sem DOM. |
| `client.js` | Telas, entrada e sessões (sozinho, anfitrião, convidado). |
| `src/table.js`, `src/render.js`, `src/cards.js` | Cartas na mesa, cenário em canvas, desenho do baralho. |
| `src/room.js`, `src/net.js` | Salas online: o anfitrião comanda; o PeerJS só apresenta os aparelhos. Ninguém recebe a mão dos outros. |
| `src/i18n.js` | Todos os textos, PT e EN. |
| `android/` | O aplicativo: uma WebView com os arquivos deste repositório. |
| `ios/` | O aplicativo para iPhone e iPad: uma WKWebView com os mesmos arquivos. |
| `docs/showcase/` | Vídeos de divulgação, cartão e texto do post. |

```sh
node tests/rules.mjs && node tests/room.mjs   # testes
python3 -m http.server                        # jogar no navegador
tools/build-apk.sh                            # APK assinado (JDK 17+, Android SDK 36)
```

O APK leva só arquivos versionados no git. A chave de assinatura fica fora do repositório. Sem ela não dá para atualizar um aplicativo já instalado.

## Apoie

Feito com a ajuda do [Open Design](https://go.open-design.ai/?utm_source=affiliate&utm_medium=creator&utm_campaign=affiliate_evergreen&utm_content=aff_043&ref=88c238593f8e430784a0777a6ea27868) (link de afiliado: eu ganho uma comissão). Projeto independente, não é feito nem endossado pela equipe do Open Design.

As fontes são SIL OFL 1.1 (`assets-src/fonts/`) e o PeerJS é MIT (`vendor/peerjs/LICENSE`).
