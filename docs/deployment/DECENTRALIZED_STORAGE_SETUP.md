# PROOFCORE — Configuration du stockage décentralisé (R2 & Promtail)

Ce document détaille la configuration étape par étape pour décentraliser le stockage des fichiers vers **Cloudflare R2** et envoyer les logs du VPS vers **Grafana Cloud Loki** via **Promtail**.

---

## 1. Configuration Cloudflare R2 (Stockage Objets S3-Compatible)

### 1.1. Création du bucket R2

1. Connectez-vous à la console Cloudflare > **R2** > **Create bucket**.
2. Nom du bucket : `proofcore-uploads`.
3. (Optionnel) Configurez un domaine personnalisé (ex: `uploads.proofcore.online`) ou activez `R2.dev`.

### 1.2. Génération des identifiants API S3

1. Dans R2 > **Manage R2 API Tokens** > **Create API Token**.
2. Permissions : **Object Read & Write**.
3. Appliquez au bucket `proofcore-uploads`.
4. Notez les identifiants générés :
   - **Account ID** (présent dans l'URL du tableau de bord ou sous S3 API Endpoint)
   - **Access Key ID**
   - **Secret Access Key**
   - **Endpoint S3 API** : `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`

### 1.3. Variables d'environnement de l'application

Ajoutez ces clés dans le fichier de secrets sur le VPS (`/opt/proofcore/secrets.env`) :

```env
# Stockage R2 (Compatibilité S3)
STORAGE_DRIVER=s3
S3_ENDPOINT=https://<ACCOUNT_ID>.r2.cloudflarestorage.com
S3_REGION=auto
S3_ACCESS_KEY_ID=<VOTRE_ACCESS_KEY_ID>
S3_SECRET_ACCESS_KEY=<VOTRE_SECRET_ACCESS_KEY>
S3_BUCKET_NAME=proofcore-uploads
S3_PUBLIC_URL=https://uploads.proofcore.online
```

---

## 2. Installation et configuration de Promtail (Logs Docker → Grafana Loki)

Promtail collecte les logs des conteneurs Docker sur le VPS et les expédie à Grafana Cloud Loki.

### 2.1. Fichier de configuration Promtail (`/etc/promtail/config.yml`)

Créez le fichier de configuration sur le VPS `/etc/promtail/config.yml` :

```yaml
server:
  http_listen_port: 9080
  grpc_listen_port: 0

positions:
  filename: /tmp/positions.yaml

clients:
  - url: https://<GRAFANA_LOKI_USER>:<GRAFANA_LOKI_API_KEY>@<GRAFANA_LOKI_HOST>/loki/api/v1/push

scrape_configs:
  - job_name: docker
    docker_sd_configs:
      - host: unix:///var/run/docker.sock
        refresh_interval: 5s
    relabel_configs:
      - source_labels: ["__meta_docker_container_name"]
        regex: "/(.*)"
        target_label: "container"
      - source_labels: ["container"]
        target_label: "app"
      - action: replace
        replacement: "proofcore-vps"
        target_label: "host"
```

### 2.2. Déploiement via Docker Compose sur le VPS

Ajoutez le service `promtail` dans `/opt/proofcore/promtail/docker-compose.yml` :

```yaml
version: "3.8"

services:
  promtail:
    image: grafana/promtail:2.9.4
    container_name: proofcore-promtail
    restart: unless-stopped
    volumes:
      - /etc/promtail/config.yml:/etc/promtail/config.yml:ro
      - /var/run/docker.sock:/var/run/docker.sock:ro
      - /var/lib/docker/containers:/var/lib/docker/containers:ro
    command: -config.file=/etc/promtail/config.yml
    mem_limit: 256m
```

Pour démarrer Promtail :

```bash
docker compose -f /opt/proofcore/promtail/docker-compose.yml up -d
```

### 2.3. Vérification des logs dans Grafana Loki

Dans Grafana Cloud > **Explore** > sélectionnez la source **Loki** et filtrez par :
`{host="proofcore-vps", container="proofcore-app"}`

---

## 3. Tableau de Suivi de Livraison

| Fonction                    | Code présent | Test exécuté     | Test réussi | Parcours vérifié | Production vérifiée                  |
| --------------------------- | ------------ | ---------------- | ----------- | ---------------- | ------------------------------------ |
| Documentation R2 & Promtail | VÉRIFIÉ      | VÉRIFIÉ (`read`) | VÉRIFIÉ     | VÉRIFIÉ          | NON VÉRIFIÉ (en attente secrets VPS) |
