# SHELL SWITCH 2.0: documento di design

Stato: **bozza da approvare** prima di scrivere codice.
Piattaforma: **solo CrazyGames** (desktop e mobile). Playgama abbandonato.
Nome: resta **SHELL SWITCH**.

---

## 1. Perché un 2.0

La versione 1.0 è stata rifiutata da CrazyGames con la motivazione generica "non all'altezza".
Di solito un rifiuto così riguarda la **prima impressione**: cosa vede e prova il giocatore nei primi 60 secondi, quanto il gioco sembra rifinito e quanto è chiaro cosa fare.
La 1.0 aveva tre punti deboli:

- **Ritmo**: lunghe camminate, missioni lunghe, il momento divertente (entrare in un corpo) arrivava tardi.
- **Chiarezza**: una città grande e aperta con tanti obiettivi intrecciati, in cui era facile perdersi.
- **Rifinitura**: stile gradevole, ma animazioni, reazioni ed effetti ancora da prototipo.

Il 2.0 risponde a tutti e tre:

- **Livelli brevi e concentrati** di 3-6 minuti, con un solo obiettivo chiaro.
- **Possessione entro 15 secondi** dall'inizio del primo livello.
- **Stesso stile grafico** (low-poly procedurale), ma con molta più cura: animazioni comiche, reazioni esagerate, effetti, luce, interfaccia e suoni.

## 2. Il gioco in una riga

> Glim, un piccolo alieno, si schianta a Fizzwick e i pezzi della sua astronave finiscono in mano agli abitanti. Entra nei loro corpi (persone e animali), usa i loro talenti e combina il caos giusto per riprenderseli.

**Tono**: comico, per famiglie, mai cattivo. Nessuno si fa male davvero: si cade, si scappa, ci si arrabbia in modo buffo.

## 3. Pilastri

1. **Diventa chiunque**: ogni personaggio cambia cosa puoi fare, anche il modo in cui cammini e la voce.
2. **Più soluzioni**: ogni livello si risolve in almeno 2 modi, più uno segreto.
3. **Caos divertente**: le reazioni della folla sono il premio. Ogni azione produce una reazione visibile.
4. **Partite brevi**: un livello sta in una pausa caffè, e alla fine c'è sempre voglia di "un altro".

## 4. Struttura del gioco

```
Titolo → Mappa di Fizzwick → Livello (3-6 min) → Risultati (stelle, monete) → Mappa
                            ↘ Modalità Caos (dopo il livello 3)
                            ↘ Armadio di Glim (costumi) / Collezione / Trofei
```

### 4.1 Mappa di Fizzwick
- È una **schermata-mappa illustrata** della città, disegnata in 2D con la stessa palette del gioco, con 3 quartieri.
- Ogni livello è un'icona con il lucchetto e le stelle ottenute. Basta toccarla per entrare.
- I livelli si sbloccano **in ordine**. Alcuni richiedono anche un numero minimo di stelle, così le ripetizioni valgono la pena.
- Sulla mappa si vede Glim che "salta" da un livello all'altro.

### 4.2 Stelle per livello
- ★ **Completato**: recuperi il pezzo dell'astronave.
- ★ **Inosservato**: finisci il livello senza mai far scattare un allarme completo.
- ★ **Soluzione segreta**: risolvi il livello nel modo nascosto, oppure trovi il segreto del livello.

Ogni livello nasconde anche **1 costume** per Glim e **3 cartoline** da collezione.

### 4.3 Se ti scoprono
- Il sospetto sale. Quando tocca il massimo scatta l'allarme e una guardia (o il personaggio responsabile) ti insegue.
- Se ti prende, **Glim viene sbalzato fuori dal corpo** con un'animazione comica e riappare all'**ultimo checkpoint** (2-3 per livello). Gli oggetti e i progressi fatti restano.
- Non c'è mai un "Game Over": perdi solo la stella "Inosservato".

### 4.4 Modalità Caos (si sblocca dopo il livello 3)
- È una piazza di Fizzwick piena di gente e animali, e **puoi possedere chiunque**, compresi i personaggi dei livelli già completati.
- C'è un **misuratore di caos**: ogni reazione dà punti (urli, cadute, fughe, folle che seguono, conga…), e le catene di reazioni danno un moltiplicatore.
- **Sfide a tempo** (60-120 s), per esempio:
  - "Fai cadere 10 persone";
  - "Porta 15 persone alla fontana";
  - "Fai scappare il cane del sindaco 3 volte";
  - "Caos x5 in 30 secondi".
- **Sfida del giorno**: cambia ogni giorno, scelta in base alla data, e dà più monete.
- Le sfide danno monete e trofei. Le stelle delle sfide sbloccano costumi speciali.

## 5. Comandi

| Azione | Desktop | Mobile |
|---|---|---|
| Muoversi / correre | WASD / Shift | joystick a sinistra (spingi al bordo per correre) |
| Telecamera | mouse (clic per catturarlo), rotellina per lo zoom | trascina a destra |
| Salto | Spazio | pulsante Salto |
| Possiedi / usa / parla | E | pulsante E (mostra l'azione) |
| **Salta nel vicino** | E puntando un altro personaggio mentre sei dentro qualcuno | pulsante E |
| Abilità del corpo | F | pulsante F grande (mostra l'abilità) |
| Esci dal corpo | Q | pulsante Q |
| Aiuto | H | tocca il pannello obiettivo |
| Pausa | P | pulsante pausa |

**Novità rispetto alla 1.0**: il **salto diretto da un corpo all'altro**. Glim vola dentro il personaggio vicino, con un piccolo arco luminoso, senza tornare a terra.
È il gesto chiave del 2.0: veloce, spettacolare e alla base delle combo.

**Telefono in verticale**: compare l'avviso "Ruota il telefono" con un'animazione di Glim.

## 6. Sistemi di gioco

### 6.1 Possessione
- Si entra da alieno (E vicino a qualcuno) oppure con un salto da un altro corpo.
- Alcuni personaggi sono **"svegli"** e non si lasciano possedere se ti vedono entrare: guardie e personaggi chiave.
  - Per entrarci devi distrarli, prenderli alle spalle o farli addormentare.
  - È la base del puzzle.
- Quando sei dentro un corpo cambiano camminata, voce, altezza della telecamera e abilità (F).

### 6.2 Sospetto
- Ogni NPC ha un **indicatore sopra la testa**: "?" giallo che cresce, poi "!" rosso.
- Fanno salire il sospetto:
  - vedere Glim da alieno;
  - un personaggio che fa cose "fuori ruolo" (un bambino che apre la cassaforte, un piccione che preme pulsanti);
  - entrare in zone vietate con il corpo sbagliato.
- Il sospetto scende se esci dalla loro vista o se usi il corpo "giusto" per quella zona.
- **Colori e suoni sono coerenti in tutto il gioco**, così il sistema si capisce senza spiegazioni.

### 6.3 Combo
Alcune azioni si combinano fra loro:

- Cibo piccante della cuoca + chiunque lo mangi → corre impazzito e travolge gli altri.
- Fischio dell'arbitro + mascotte che balla → tutto lo stadio fa la ola.
- Ruggito del leone + folla → fuga generale che apre i passaggi.
- Bouquet della sposa + zio ballerino → conga che trascina tutti dove vuoi.

Le combo danno monete bonus e sono spesso la chiave della **soluzione segreta**.

### 6.4 Aiuti
- Il **pannello obiettivo** mostra un solo passo alla volta, chi può farlo (con il ritratto) e dove si trova.
- **Gli aiuti crescono da soli** se resti bloccato (come nella 1.0, ma più presto, a 40/90/150 s).
- C'è anche un **aiuto immediato** con pubblicità facoltativa ("Guarda un annuncio per la soluzione").

## 7. Personaggi (circa 26)

Legenda: ⟲ = già esistente nella 1.0 (modello e abilità da rifinire), ✚ = nuovo, 🐾 = animale (rig nuovo a 4 zampe o da uccello).

| Personaggio | Abilità (F) | Prima apparizione |
|---|---|---|
| **Glim** (alieno) ⟲ | Scatto saltellante, passa nei tubi di ventilazione | sempre |
| **Brick**, facchino forzuto ⟲ | Solleva e lancia oggetti pesanti, sfonda casse | L1 |
| **Ugo**, controllore ✚ | "Biglietto prego!": ferma chiunque gli passi davanti, apre i tornelli | L1 |
| **Chef Bun**, cuoca ⟲ | Cucina: piatti che attirano, addormentano o fanno impazzire (piccante) | L2 |
| **Rosa**, la sposa ✚ | Lancio del bouquet: tutti corrono a prenderlo | L2 |
| **Zio Tano**, ballerino ✚ | Avvia una conga che trascina chi gli sta vicino | L2 |
| **Noodle**, clown ⟲ | Spettacolo: la folla si ferma a guardare | L3 |
| **Bruno**, domatore ✚ | Schiocco di frusta (finto): gli animali obbediscono | L3 |
| **Leone** 🐾✚ | Ruggito: fuga generale; spinge oggetti enormi | L3 |
| **Lady Mopewell**, fantasma ⟲ | Diventa trasparente (attraversa le sbarre), "BUU!" spaventa | L4 |
| **Guardia notturna** ✚ | Torcia: controlla le zone, ha le chiavi delle sale | L4 |
| **Slink**, ladro ⟲ | Scassina serrature, ruba dalle tasche | L4 |
| **Piccione** 🐾✚ | Vola su punti alti (brevi voli), prende oggetti piccoli | L5 |
| **Biscotto**, il cane 🐾✚ | Fiuta (mostra la scia verso oggetti nascosti), scava, abbaia | L5 |
| **Giardiniere** ✚ | Pompa dell'acqua: bagna e allontana, fa crescere piante rampicanti | L5 |
| **Regista** ✚ | "Azione!" / "Stop!": blocca tutti sul set per qualche secondo | L6 |
| **Stuntman** ✚ | Tuffo acrobatico: supera buche e ostacoli, cade senza farsi male | L6 |
| **Velvet Vox**, diva ⟲ | Canto: la folla la segue; capricci: tutti accorrono | L6 |
| **Mascotte** ✚ | Balletto: carica il pubblico; placcaggio buffo | L7 |
| **Arbitro** ✚ | Fischio e cartellino rosso: manda via una persona | L7 |
| **Officer Pina**, poliziotta ⟲ | Fischietto: ordina di spostarsi, apre transenne | L7 |
| **Cassiera** ✚ | Annuncio all'altoparlante: richiama il personale in un punto | L8 |
| **Bimbo capriccioso** ✚ | Capriccio: i genitori e il personale accorrono; passa in spazi piccoli | L8 |
| **Prof. Volta**, scienziata ⟲ | Scarica elettrica: accende o spegne le macchine | L9 |
| **Robot** ✚ | Magnete: attira oggetti metallici; molto pesante (preme le piastre) | L9 |
| **Cavia** 🐾✚ | Minuscola: passa nei tubi del laboratorio, corre nella ruota (genera corrente) | L9 |
| **Sindaco Bumbleton** ⟲ | Decreto: apre qualsiasi porta del municipio, proclama la festa | L10 |

Ogni personaggio ha **nome, breve biografia, voce, camminata, 3 reazioni comiche** e un ritratto per la collezione.
Le comparse (passanti, turisti, bambini, anziani) restano possedibili **nella modalità Caos**, con abilità buffe come nella 1.0.

## 8. I 10 livelli

Ogni livello ha: un'ambientazione compatta di circa 60×60 m, che si attraversa in 20-30 secondi di corsa; un obiettivo; i personaggi chiave; 2 soluzioni normali più una segreta; i checkpoint; 1 costume e 3 cartoline nascosti.

### Quartiere 1: Centro

**L1. La stazione** (tutorial, 2-3 min)
- *Obiettivo*: il pezzo è finito nel deposito bagagli, oltre i tornelli.
- *Insegna*: possedere (E), abilità (F), uscire (Q), il salto fra corpi.
- *Soluzioni*:
  - A) Brick solleva il baule che blocca la porta di servizio.
  - B) Il controllore Ugo apre i tornelli.
  - ★ Segreta: salta da Ugo a Brick in volo, lancia il baule sul pulsante del nastro e il pezzo arriva da solo.
- *Inizio*: Glim si schianta e entro 15 s il gioco suggerisce "Premi E per entrare nel facchino".

**L2. Il matrimonio** (4 min)
- *Obiettivo*: il pezzo è nascosto dentro la torta nuziale, sorvegliata dalla wedding planner.
- *Soluzioni*:
  - A) La cuoca serve antipasti al piccante alla planner, che corre via.
  - B) Zio Tano porta via gli invitati con una conga e libera il passaggio.
  - ★ Segreta: Rosa lancia il bouquet sulla torta, tutti si tuffano e la torta "esplode" di panna (combo bouquet + conga).

**L3. Il circo** (4-5 min)
- *Obiettivo*: il leone ha ingoiato il pezzo e sta nella gabbia.
- *Soluzioni*:
  - A) Il clown distrae il pubblico, il domatore apre la gabbia e il leone esce. Possiedi il leone e "starnutisci" il pezzo.
  - B) La cuoca prepara una bistecca e la usa per attirare il leone fuori.
  - ★ Segreta: entra nel leone, ruggisci durante lo spettacolo del clown e lo spettacolo diventa un successo (pioggia di coriandoli).
- *Sblocca la modalità Caos al termine.*

### Quartiere 2: Cultura

**L4. Il museo di notte** (5 min, stealth)
- *Obiettivo*: il "meteorite" esposto è in realtà il pezzo, dentro una teca con laser.
- *Soluzioni*:
  - A) Il fantasma attraversa le sbarre dell'archivio e spegne i laser.
  - B) Il ladro scassina la sala, la guardia usa le chiavi.
  - ★ Segreta: il fantasma fa "BUU!" alla guardia, che scappa lasciando le chiavi; poi entri nel ladro e prendi tutto senza allarmi.
- *Checkpoint* a ogni sala. Il livello della stella "Inosservato".

**L5. Il parco** (4 min)
- *Obiettivo*: il pezzo è finito in un nido in cima all'albero più alto.
- *Soluzioni*:
  - A) Il piccione vola di ramo in ramo.
  - B) Il giardiniere fa crescere il rampicante e un passante posseduto ci si arrampica.
  - ★ Segreta: il cane fiuta la scia fino alla vecchia scala nascosta del custode.
- *Nota*: il primo livello con gli animali. Insegna il volo breve.

**L6. Il set cinematografico** (5 min)
- *Obiettivo*: il pezzo è usato come "oggetto di scena" in mano alla diva.
- *Soluzioni*:
  - A) Il regista grida "Stop!", tutti si bloccano e prendi il pezzo.
  - B) Lo stuntman fa un tuffo sbagliato, la scena crolla e la diva molla tutto.
  - ★ Segreta: entra nella diva, fai un capriccio e chiedi tu il pezzo "come portafortuna".

### Quartiere 3: Città

**L7. Lo stadio** (5 min)
- *Obiettivo*: il pezzo è il pallone della finale, a centrocampo.
- *Soluzioni*:
  - A) La mascotte carica il pubblico e l'invasione di campo copre la tua corsa.
  - B) L'arbitro espelle il portiere e tu entri al suo posto.
  - ★ Segreta: fischio dell'arbitro + balletto della mascotte = ola di tutto lo stadio, partita sospesa.

**L8. Il supermercato** (5 min)
- *Obiettivo*: il pezzo è nella cassaforte del direttore, nel retro.
- *Soluzioni*:
  - A) La cassiera chiama il personale alla cassa 1 e il retro resta vuoto.
  - B) Il bimbo capriccioso fa un capriccio, il direttore accorre e lascia aperto.
  - ★ Segreta: il bimbo passa nel condotto dei carrelli e apre dall'interno; poi possiedi il direttore.

**L9. Il laboratorio** (5-6 min)
- *Obiettivo*: la macchina che può riparare il pezzo principale è spenta e senza corrente.
- *Soluzioni*:
  - A) La scienziata accende i generatori uno per uno.
  - B) La cavia corre nella ruota, che genera corrente; il robot preme la piastra.
  - ★ Segreta: il robot attira con il magnete tutto il metallo e crea il "super circuito".

**L10. Il municipio** (finale, 6 min)
- *Obiettivo*: l'ultimo pezzo è nella fascia del sindaco, durante la festa cittadina.
- *Uso*: è il livello di tutti i poteri. Compaiono personaggi dei livelli precedenti e servono salti a catena fra 4-5 corpi.
- *Finale*: il sindaco proclama la festa, Glim ripara l'astronave e decolla tra i fuochi d'artificio. Titoli di coda con tutti i personaggi.
- *Dopo il finale*: modalità Caos estesa (nuove sfide) e livelli rigiocabili per le stelle mancanti.

> Il livello 5, soluzione B, va ancora definito meglio: è uno dei punti da discutere.

## 9. Progressione ed economia

- **Monete**: dai livelli (in base alle stelle), dalle sfide Caos, dalle combo e dalle cartoline.
- **Armadio di Glim**: circa **30 costumi** (cappelli, occhiali, mantelli, scie colorate).
  - 10 si trovano nascosti nei livelli.
  - 15 si comprano con le monete.
  - 5 sono premi delle sfide Caos.
  - Il costume resta visibile anche quando Glim salta fra i corpi (scia colorata).
- **Collezione personaggi**: scheda con ritratto, biografia e abilità di ognuno, sbloccata al primo possesso.
- **Trofei**: circa 20, alcuni segreti.
- **Durata stimata**:
  - storia circa 1 ora;
  - tutte le stelle più la Caos 2-3 ore;
  - sfida del giorno per tornare.

## 10. Pubblicità (CrazyGames SDK)

- **Midgame**: solo tra un livello e l'altro, al ritorno alla mappa, dal livello 2 in poi. Mai durante il gioco o dal menu di pausa. La frequenza la decide l'SDK.
- **Rewarded (facoltative)**:
  - aiuto immediato con la soluzione;
  - raddoppio delle monete a fine livello;
  - prova di un costume per un livello;
  - +30 secondi in una sfida Caos fallita.
- Durante gli annunci il gioco va in pausa e l'audio si spegne. Restano anche `gameplayStart/Stop`, `happytime` a fine livello con 3 stelle e i salvataggi nel cloud.

## 11. Qualità visiva (risposta al "non all'altezza")

Lo stile resta quello della 1.0 (low-poly, colori pastello, tutto generato via codice). Cambia il livello di cura:

- **Animazioni dei personaggi**:
  - schiacciamento ed elasticità (squash & stretch);
  - salto con anticipo e atterraggio;
  - inciampi, cadute comiche, fughe con le braccia al cielo, esultanze;
  - camminate diverse per ogni personaggio.
- **Reazioni**: icone sopra la testa, faccine espressive (occhi e bocca animati) e fumetti corti.
- **Effetti**:
  - polvere ai passi;
  - lampo e anelli luminosi quando possiedi;
  - scia del salto fra corpi;
  - coriandoli, stelline, onde d'urto per i ruggiti e i fischi.
- **Luce e colore**:
  - luce calda e ombre morbide;
  - ogni livello ha la sua atmosfera (notte blu al museo, tramonto allo stadio, neon al circo);
  - contorno leggero sui personaggi per staccarli dallo sfondo.
- **Ambienti più ricchi**:
  - più oggetti di scena, cartelli, piante e dettagli;
  - ogni livello leggibile a colpo d'occhio: entrate, obiettivo e zone vietate.
- **Interfaccia nuova**:
  - mappa illustrata, schermata risultati con le stelle che "cadono", armadio dei costumi;
  - pulsanti grandi su mobile;
  - stile coerente "a adesivi" come la 1.0, ma più curato.
- **Primo impatto**:
  - schermata titolo animata con Glim che salta fra i personaggi;
  - si gioca entro **3 secondi** dal clic su "Gioca".
- **Copertine e trailer**: rifatti con immagini **vere del gioco**, per evitare la differenza tra copertina e gioco.

## 12. Audio

- Musica procedurale come nella 1.0, con **un tema per livello** e variazioni quando scatta l'allarme o la modalità Caos.
- Voci "farfugliate" diverse per ogni personaggio. Ruggiti, cinguettii e abbai per gli animali.
- Sonoro di interfaccia più ricco (stelle, monete, sblocchi).

## 13. Lingue

Testi in **inglese, italiano, spagnolo, portoghese, francese e tedesco**, scelti in automatico dalla lingua del giocatore (SDK o browser) e modificabili nelle impostazioni.
Le voci sono farfugliate, quindi non vanno tradotte.

## 14. Prestazioni e piattaforme

- Obiettivo: **60 fps su un PC medio, almeno 30 fps su Chromebook e telefoni di fascia media**.
- **Qualità automatica**: abbassa risoluzione e ombre se il gioco rallenta. In più un'opzione "Grafica: bassa/media/alta".
- I livelli sono piccoli, quindi si costruiscono in meno di 1 secondo. Pacchetto totale sotto 2 MB.
- Funziona dentro l'iframe di CrazyGames, a schermo intero e con qualsiasi dimensione di finestra.

## 15. Piano tecnico

**Cosa si riusa dalla 1.0**: motore (renderer, input, telecamera, collisioni), rig e facce dei personaggi, cervello degli NPC e sospetto, audio, effetti, integrazione CrazyGames, base dell'interfaccia.

**Cosa si rifà o si aggiunge**:
- **Sistema a livelli**: ogni livello è un modulo con mappa, personaggi, obiettivi, soluzioni, checkpoint e segreti. Il `Game.ts` gigante della 1.0 viene diviso in sistemi più piccoli.
- **Rig per animali**: quadrupede (leone, cane, cavia) e uccello (piccione).
- **Salto fra corpi**, combo, nuovo sistema di stelle e checkpoint.
- **Mappa, risultati, armadio, collezione, trofei**, modalità Caos e sfide.
- **Lingue** e **qualità automatica**.
- **Test automatici**: un "bot" che completa ogni livello con ogni soluzione, come per la 1.0.

**Fasi di lavoro** (consegna finale unica, come richiesto):
1. Ristrutturazione del codice e sistema a livelli, mappa e schermata risultati.
2. **Livello 1 rifinito al massimo**: diventa il riferimento di qualità per tutti gli altri. Te lo mostro per un "sì, è questo il livello".
3. Livelli 2-10, animali, combo.
4. Modalità Caos, costumi, collezione, trofei.
5. Lingue, prestazioni, prove su mobile, bot di test per tutte le soluzioni.
6. Copertine e trailer dal gioco vero, pacchetto CrazyGames.

Il lavoro è grande e richiederà molte sessioni. Salverò spesso sul branch, perché l'ambiente di lavoro può essere azzerato fra una sessione e l'altra.

## 16. Punti ancora aperti

1. **L5, soluzione B**: come si sale sull'albero senza il piccione? Proposta: il giardiniere fa crescere il rampicante e qualunque persona ci si arrampica.
2. **Lingue**: le 6 proposte vanno bene?
3. **Costumi**: tutti cosmetici, oppure alcuni con piccoli effetti (scia, suono)? Proposta: solo cosmetici più scia e suono.
4. **Checkpoint di qualità dopo il livello 1**: vuoi vederlo prima che io proceda, o preferisci davvero solo la consegna finale?
