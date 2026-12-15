# KICHUB : gérer le juridique en attendant l'immatriculation

Ce document prépare vos décisions. Il ne remplace pas un juriste de votre pays : faites-lui relire les points marqués **à confirmer**.

## 1. Votre situation

- KICHUB, trois associés, pas encore de statut juridique.
- Une société non immatriculée ne peut pas, en général, signer ni encaisser en son nom. **Les personnes qui s'engagent le font personnellement**, et parfois toutes les trois ensemble (à confirmer).
- Le site le dit déjà : « société en cours de constitution, pas encore immatriculée ». N'écrivez nulle part « SARL », « SAS » ou un numéro avant de l'avoir.

## 2. Trois façons d'ouvrir

| Voie                                              | Ce que cela veut dire                                                                 | Risque                                                                   |
| ------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| **A. Ouvrir gratuitement maintenant** (conseillé) | Comptes et analyses ouverts, aucun paiement réel                                      | Faible. Il faut tout de même un nom et une adresse de contact            |
| B. Vendre au nom d'un associé                     | Un associé déclaré comme indépendant encaisse, puis transfère l'activité à la société | Cette personne porte seule les impôts, les litiges et les remboursements |
| C. Attendre l'immatriculation                     | Aucun paiement avant le numéro                                                        | Aucun sur la vente, mais vous démarrez plus tard                         |

Le logiciel suit la voie A sans rien faire : **les paiements réels sont refusés** tant que le vendeur n'est pas identifié.

## 3. Le seul fichier à remplir

`packages/contracts/src/operator.ts` alimente les pages légales et le verrou des paiements.

1. Pour ouvrir (A) : renseignez `responsiblePerson`, `address` et `country`. Ces informations seront **publiques**. Une adresse de domiciliation évite de publier un domicile.
2. Ces champs n'ouvrent pas les paiements à eux seuls. Pour vendre, il faut aussi passer `salesOpen` à `true`, et poser une clé SasPay réelle.
3. À l'immatriculation : `status: "registered"`, `legalName`, `legalForm`, `registrationNumber`. Le texte des pages change tout seul.

## 4. L'accord entre vous trois, à signer cette semaine

Un accord écrit et daté, même avant la société. Points à trancher :

- [ ] Parts de chacun, et ce que chacun apporte : argent, temps, code, matériel.
- [ ] Parts acquises progressivement, pour le cas où quelqu'un part tôt.
- [ ] Qui décide seul, et de quoi. Quelles décisions demandent l'accord des trois.
- [ ] **Propriété du code, du nom PROOFCORE, du nom KICHUB et du domaine : cédés à la société dès sa création.** Sans cela, chacun reste propriétaire de ce qu'il a écrit.
- [ ] Qui avance les dépenses, et comment il est remboursé.
- [ ] Départ, désaccord, décès : prix des parts et règle de sortie.
- [ ] Confidentialité, et pas de projet concurrent.
- [ ] Liste des engagements pris avant la création (hébergement, domaine, abonnements), à faire reprendre par la société dans ses statuts.

## 5. Créer la société

1. Choisissez le pays et la forme avec un juriste ou le guichet des entreprises.
2. Vérifiez que « KICHUB » et « PROOFCORE » sont libres : registre des sociétés, puis base des marques de votre région.
3. Rédigez les statuts, déposez le capital, immatriculez.
4. Ouvrez un compte bancaire au nom de la société.
5. Transférez à la société : domaine, GitHub, Cloudflare, serveur, SasPay, messagerie, npm.
6. Demandez à un comptable : régime d'impôt, TVA sur les ventes en ligne à l'étranger, forme des factures.

## 6. SasPay

- SasPay vérifie l'identité du marchand avant les paiements réels. Demandez-leur : acceptent-ils un compte au nom d'une personne, puis son transfert à la société ?
- L'argent doit arriver sur le compte du **vendeur affiché sur le site**, jamais sur celui d'un autre associé.

## 7. Déjà en place dans le produit

| Sujet                                                  | Où                                                | Statut                                               |
| ------------------------------------------------------ | ------------------------------------------------- | ---------------------------------------------------- |
| Mentions légales, conditions de vente, confidentialité | `/legal/notice`, `/legal/sales`, `/legal/privacy` | Textes prêts, **relecture par un juriste NON FAITE** |
| Accord du client enregistré avec la version acceptée   | case au paiement, journal `terms.accepted`        | VÉRIFIÉ par test                                     |
| Verrou des paiements réels                             | `missingSellerFacts`                              | VÉRIFIÉ par test                                     |
| Reçu par e-mail                                        | `billing-emails.ts`                               | VÉRIFIÉ par test, envoi réel NON VÉRIFIÉ             |
| Facture fiscale                                        | aucune                                            | ABSENT : dépend du comptable                         |

## 8. Promesses faites dans les conditions de vente, à valider à trois

- Remboursement d'un double paiement et d'un paiement qui n'a pas ouvert l'offre.
- Si le service s'arrête : prévenir par e-mail et rembourser la part non utilisée.
- Réponse sous 30 jours aux demandes sur les données personnelles.
