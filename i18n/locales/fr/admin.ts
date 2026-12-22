import type en from '../en/admin';

// French messages for the "admin" namespace. The type makes a missing or extra
// key a type-check error.
const admin: Record<keyof typeof en, string> = {
  // Header
  'admin.header.title': 'Tableau de bord super administrateur',
  'admin.header.subtitle': 'Gérez toutes les équipes et leurs e-mails de récupération',
  'admin.header.exit': 'Quitter le mode administrateur',

  // Shared by several blocks and tabs
  'admin.saving': 'Enregistrement…',
  'admin.refresh': 'Actualiser',
  'admin.actions': 'Actions',
  'admin.notice.sessionExpired': 'La session super administrateur a expiré. Veuillez vous reconnecter.',
  'admin.notice.downloadBackupFailed': 'Le téléchargement de la sauvegarde a échoué',

  // Info message
  'admin.info.title': 'Message d’information',
  'admin.info.description':
    'Affichez une annonce importante sur la page de sélection des équipes et sur les tableaux de bord des équipes. Laissez vide pour masquer le message.',
  'admin.info.placeholder': 'p. ex. Maintenance planifiée dimanche de 2\u00a0h à 4\u00a0h…',
  'admin.info.preview': 'Aperçu\u00a0:',
  'admin.info.save': 'Enregistrer le message',
  'admin.info.saveFailed': 'L’enregistrement du message d’information a échoué',
  'admin.info.saved': 'Message d’information mis à jour',
  'admin.info.loadFailed': 'Le message d’information n’a pas pu être lu. Rien n’a été modifié\u202f; réessayez.',
  'admin.info.retry': 'Réessayer',

  // Feedback notifications
  'admin.notifications.title': 'Notifications de retours',
  'admin.notifications.description':
    'Configurez les notifications par e-mail envoyées lorsque des utilisateurs soumettent un retour (signalement de bug ou demande de fonctionnalité). Nécessite une configuration SMTP sur le serveur.',
  'admin.notifications.emailLabel': 'Adresse e-mail de l’administrateur',
  'admin.notifications.emailPlaceholder': 'admin@example.com',
  'admin.notifications.emailHint': 'Laissez vide pour désactiver les notifications par e-mail des nouveaux retours.',
  'admin.notifications.saveEmail': 'Enregistrer l’e-mail',
  'admin.notifications.saveEmailFailed': 'L’enregistrement de l’e-mail de l’administrateur a échoué',
  'admin.notifications.emailSaved': 'E-mail de l’administrateur mis à jour',
  'admin.notifications.emailInvalid': 'Saisissez une seule adresse e-mail valide, ou laissez le champ vide pour désactiver les notifications',
  'admin.notifications.newTeamTitle': 'Notification de nouvelle équipe',
  'admin.notifications.newTeamDescription':
    'Recevez un e-mail lorsqu’une nouvelle équipe est créée. Nécessite une adresse e-mail d’administrateur et une configuration SMTP.',
  'admin.notifications.newTeamNeedsEmail': 'Définissez d’abord une adresse e-mail d’administrateur',
  'admin.notifications.newTeamEnabled': 'Notifications de nouvelle équipe activées',
  'admin.notifications.newTeamDisabled': 'Notifications de nouvelle équipe désactivées',
  'admin.notifications.newTeamFailed': 'La mise à jour du paramètre de notification a échoué',
  'admin.notifications.loadFailed':
    'Les paramètres de notification n’ont pas pu être lus. Rien n’a été modifié\u202f; réessayez.',
  'admin.notifications.retry': 'Réessayer',

  // AI assistant
  'admin.ai.title': 'Assistant IA',
  'admin.ai.description':
    'Connectez un LLM compatible OpenAI pour activer les suggestions automatiques de titres de groupe, la génération de synthèses de rétrospective et l’analyse IA des actions\u00a0: chaque action ajoutée à une rétrospective ou à un bilan de santé est envoyée au LLM avec son sujet dès son ajout, sauf si le facilitateur désactive l’analyse pour la session, et son auteur ou le facilitateur peut en demander une reformulation.',
  'admin.ai.apiUrlLabel': 'URL de l’API',
  'admin.ai.apiUrlPlaceholder': 'https://api.openai.com/v1',
  'admin.ai.apiUrlHint': 'URL de base de l’API compatible OpenAI (p. ex. https://api.openai.com/v1)',
  'admin.ai.apiKeyLabel': 'Clé d’API',
  'admin.ai.apiKeyPlaceholder': 'sk-... (laisser vide si elle n’est pas requise)',
  'admin.ai.apiKeyHint':
    'Facultative. Requise pour des services comme OpenAI. Laissez vide si votre LLM n’exige pas d’authentification.',
  'admin.ai.modelLabel': 'Modèle',
  'admin.ai.modelPlaceholder': 'p. ex. gpt-4o-mini (facultatif)',
  'admin.ai.modelHint':
    'Nom de modèle facultatif. Certains points de terminaison l’exigent, d’autres le choisissent automatiquement.',
  'admin.ai.selfSignedTitle': 'Autoriser les certificats auto-signés',
  'admin.ai.selfSignedDescription':
    'Activez cette option pour les serveurs internes dotés de certificats TLS auto-signés ou d’entreprise.',
  'admin.ai.testing': 'Test en cours…',
  'admin.ai.test': 'Tester la connexion',
  'admin.ai.save': 'Enregistrer les paramètres',
  'admin.ai.saveFailed': 'L’enregistrement des paramètres d’IA a échoué',
  'admin.ai.saved': 'Paramètres d’IA mis à jour',
  'admin.ai.testSucceeded': 'Connexion réussie. Réponse\u00a0: «\u00a0{response}\u00a0»',
  'admin.ai.loadFailed': 'Les paramètres d’IA n’ont pas pu être lus. Rien n’a été modifié\u202f; réessayez.',
  'admin.ai.retry': 'Réessayer',
  'admin.ai.keySaved': 'Une clé est enregistrée. Elle n’est plus jamais affichée.',
  'admin.ai.replaceKey': 'Remplacer la clé',
  'admin.ai.removeKey': 'Supprimer la clé',
  'admin.ai.keepKey': 'Conserver la clé enregistrée',
  'admin.ai.keyReplaceHint': 'La nouvelle clé remplace celle qui est enregistrée lorsque vous enregistrez les paramètres.',
  'admin.ai.keyRemoveHint': 'La clé enregistrée est supprimée lorsque vous enregistrez les paramètres.',
  'admin.ai.keyMovedWarning':
    'L’adresse désigne maintenant un autre serveur, et la clé enregistrée n’est jamais envoyée à un autre serveur\u00a0: saisissez la clé de ce serveur, ou supprimez celle qui est enregistrée.',
  'admin.ai.urlInvalid':
    'Saisissez l’URL de base de l’API, qui commence par http:// ou https://, sans espace, sans nom d’utilisateur ni mot de passe, et sans chaîne de requête ni fragment.',
  'admin.ai.keyInvalid': 'Une clé ne contient que des caractères visibles, sans espace.',
  'admin.ai.keyEmpty': 'Saisissez la nouvelle clé, ou conservez celle qui est enregistrée.',
  'admin.ai.keyRequired':
    'La clé enregistrée appartient à un autre serveur. Saisissez la clé de cette adresse, ou supprimez la clé enregistrée.',
  'admin.ai.serverUpdating':
    'Le serveur est en cours de mise à jour et ne peut pas encore enregistrer les paramètres d’IA. Rien n’a été modifié\u202f; réessayez dans un instant.',

  'admin.jira.title': 'Jira',
  'admin.jira.description':
    'Connectez ce serveur à un Jira (Data Center, Server ou Cloud) pour que les équipes puissent créer leurs actions sous forme de tickets Jira. Chaque équipe enregistre ensuite son propre jeton d’accès dans ses paramètres.',
  'admin.jira.enable': 'Activer Jira',
  'admin.jira.baseUrlLabel': 'URL de base de Jira',
  'admin.jira.baseUrlPlaceholder': 'https://jira.exemple.ch',
  'admin.jira.baseUrlHint':
    'L’adresse à laquelle on ouvre Jira, avec son chemin de contexte s’il en a un (https://exemple.ch/jira). Elle doit commencer par https://, sauf sur localhost.',
  'admin.jira.selfSignedTitle': 'Autoriser les certificats auto-signés',
  'admin.jira.selfSignedDescription':
    'Désactive la vérification du certificat pour chaque appel à Jira, et le jeton de chaque équipe passe par ces appels. Fournissez plutôt au serveur votre autorité de certification interne avec NODE_EXTRA_CA_CERTS.',
  'admin.jira.testHint': 'Le test appelle Jira sans aucun jeton et n’enregistre rien.',
  'admin.jira.testing': 'Test en cours…',
  'admin.jira.test': 'Tester',
  'admin.jira.save': 'Enregistrer les paramètres Jira',
  'admin.jira.saved': 'Paramètres Jira enregistrés',
  'admin.jira.saveFailed': 'L’enregistrement des paramètres Jira a échoué',
  'admin.jira.loadFailed': 'Les paramètres Jira n’ont pas pu être lus. Rien n’a été modifié\u202f; réessayez.',
  'admin.jira.retry': 'Réessayer',
  'admin.jira.addressChangeWarning':
    'Changer l’adresse oblige chaque équipe à saisir à nouveau son jeton Jira\u00a0: un jeton n’est jamais envoyé qu’à l’adresse avec laquelle il a été vérifié.',
  'admin.jira.addressDialog.title': 'Changer l’adresse de Jira\u202f?',
  'admin.jira.addressDialog.body': 'Chaque équipe devra saisir à nouveau son jeton Jira.',
  'admin.jira.addressDialog.confirm': 'Changer l’adresse',
  'admin.jira.testSucceeded': 'Jira a répondu\u00a0: version {version}, {deployment}.',
  'admin.jira.deployment.Cloud': 'Jira Cloud',
  'admin.jira.deployment.Server': 'Jira Data Center ou Server',
  'admin.jira.testFailed': 'Le test a échoué\u00a0: {error}',
  'admin.jira.testStatus': 'Jira a répondu avec le statut HTTP {status}.',
  'admin.jira.testNotFound': 'Aucune API REST de Jira ne répond à cette adresse. Vérifiez son chemin de contexte (par exemple /jira).',
  'admin.jira.testAuthRequired':
    'Cette adresse demande une connexion avant de répondre, et le test, qui n’envoie aucun jeton, ne peut donc pas savoir si Jira s’y trouve. Le jeton de chaque équipe est vérifié lors de son enregistrement.',
  'admin.jira.testForbidden':
    'Cette adresse refuse les requêtes sans connexion, et le test, qui n’envoie aucun jeton, ne peut donc pas savoir si Jira s’y trouve. Le jeton de chaque équipe est vérifié lors de son enregistrement.',
  'admin.jira.testUnavailable': 'Le serveur n’a pas pu lancer le test. Réessayez dans un instant.',
  'admin.jira.testTls':
    'Ce serveur ne fait pas confiance au certificat de Jira. Donnez-lui votre autorité de certification interne avec NODE_EXTRA_CA_CERTS\u202f; autoriser les certificats auto-signés est le dernier recours.',
  'admin.jira.testNetwork':
    'Ce serveur n’a pas pu se connecter à l’adresse. Vérifiez le nom d’hôte et l’accès sortant du serveur\u00a0: son proxy (NODE_USE_ENV_PROXY, HTTPS_PROXY) et, pour un Jira à l’intérieur du réseau, NO_PROXY.',
  'admin.jira.testTimeout': 'Jira n’a pas répondu à temps. Vérifiez l’adresse, et que Jira fonctionne.',
  'admin.jira.testCode': 'Code\u00a0: {code}',
  'admin.jira.testRedirect': 'Jira redirige vers {location}\u00a0: saisissez plutôt cette adresse.',
  'admin.jira.testMessages': 'Message de Jira\u00a0: {messages}',

  // Full data archive (download and upload)
  'admin.data.title': 'Sauvegarde des données',
  'admin.data.description':
    'Téléchargez une archive complète de toutes les équipes et de leurs données, pour une récupération locale ou une migration.',
  'admin.data.preparing': 'Préparation de la sauvegarde…',
  'admin.data.download': 'Télécharger la sauvegarde',
  'admin.data.downloadUnavailable': 'Ce serveur ne peut pas produire le téléchargement de la sauvegarde.',
  'admin.data.generateFailed': 'La génération de la sauvegarde a échoué.',
  'admin.data.downloaded': 'Sauvegarde téléchargée',
  'admin.data.restoreTitle': 'Restauration des données',
  'admin.data.restoreDescription':
    'Importez une archive de sauvegarde {extension} téléchargée précédemment pour restaurer toutes les données. Pour ne restaurer que certaines équipes, importez plutôt le fichier dans l’onglet Sauvegardes.',
  'admin.data.fileLabel': 'Fichier de sauvegarde à restaurer',
  'admin.data.restoreWarningLabel': 'Attention\u00a0:',
  'admin.data.restoreWarning':
    '{warning} la restauration d’une sauvegarde écrase les données actuelles. Téléchargez d’abord une sauvegarde si vous risquez de devoir revenir en arrière.',
  'admin.data.restoring': 'Restauration…',
  'admin.data.upload': 'Importer et restaurer',
  'admin.data.selectArchive': 'Veuillez sélectionner une archive de sauvegarde à importer.',
  'admin.data.restoreFailed': 'La restauration de la sauvegarde a échoué.',
  'admin.data.restored': 'Sauvegarde restaurée. Actualisez la page pour charger les données mises à jour.',
  'admin.data.confirmTitle': 'Remplacer toutes les données par ce fichier\u202f?',
  'admin.data.confirmBody':
    'Chaque équipe, ses sessions et ses paramètres, ainsi que chaque session en cours, sont remplacés par le contenu de {file}.',
  'admin.data.confirmSnapshot':
    'Un instantané protégé des données actuelles est pris d’abord\u00a0: il reste dans l’onglet Sauvegardes jusqu’à ce que vous le supprimiez.',
  'admin.data.confirm': 'Remplacer toutes les données',

  // Tab bar
  'admin.tabs.teams': 'Équipes ({count})',
  'admin.tabs.feedbacks': 'Retours ({count})',
  'admin.tabs.live': 'Sessions en direct',
  'admin.tabs.logs': 'Journaux du serveur',
  'admin.tabs.backups': 'Sauvegardes',
};

export default admin;
