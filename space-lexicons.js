export const SPACE_LEXICONS = [
  {
    lexicon: 1,
    id: 'agency.lastnpcalex.comments',
    defs: {
      main: {
        type: 'space',
        description: 'Publicly readable ATProto Space for transmission comments, likes, and moderation labels on lastnpcalex.agency.',
        key: 'literal:main',
        title: 'lastnpcalex.agency Comments',
        collections: [
          'agency.lastnpcalex.comment',
          'agency.lastnpcalex.like',
          'agency.lastnpcalex.sentiment',
          'com.atproto.label.record',
        ],
      },
    },
  },
  {
    lexicon: 1,
    id: 'agency.lastnpcalex.comment',
    defs: {
      main: {
        type: 'record',
        description: 'A comment on a transmission inside the agency.lastnpcalex.comments Space.',
        key: 'tid',
        record: {
          type: 'object',
          required: ['subject', 'message', 'createdAt'],
          properties: {
            subject: {
              type: 'string',
              format: 'at-uri',
              description: 'AT-URI of the transmission being commented on.',
            },
            message: {
              type: 'string',
              minLength: 1,
              maxLength: 5000,
              maxGraphemes: 500,
            },
            replyTo: {
              type: 'string',
              format: 'at-uri',
              description: 'Optional parent comment URI within the Space.',
            },
            createdAt: {
              type: 'string',
              format: 'datetime',
            },
          },
        },
      },
    },
  },
  {
    lexicon: 1,
    id: 'agency.lastnpcalex.like',
    defs: {
      main: {
        type: 'record',
        description: 'A like on a comment inside the agency.lastnpcalex.comments Space.',
        key: 'any',
        record: {
          type: 'object',
          required: ['targetUri', 'createdAt'],
          properties: {
            targetUri: {
              type: 'string',
              format: 'at-uri',
              description: 'Space or AT-URI of the liked comment.',
            },
            subject: {
              type: 'string',
              format: 'did',
              description: 'Optional authority DID for backwards compatibility.',
            },
            createdAt: {
              type: 'string',
              format: 'datetime',
            },
          },
        },
      },
    },
  },
  {
    lexicon: 1,
    id: 'agency.lastnpcalex.forum',
    defs: {
      main: {
        type: 'space',
        description: 'Invite-only private classic bulletin board Space anchored on lastnpcalex.agency.',
        key: 'literal:main',
        title: 'lastnpcalex.agency Private Forum',
        collections: [
          'agency.lastnpcalex.forum.board',
          'agency.lastnpcalex.forum.topic',
          'agency.lastnpcalex.forum.post',
          'agency.lastnpcalex.forum.profile',
          'agency.lastnpcalex.forum.modAction',
          'agency.lastnpcalex.forum.role',
          'com.atproto.label.record',
        ],
      },
    },
  },
  {
    lexicon: 1,
    id: 'agency.lastnpcalex.forum.board',
    defs: {
      main: {
        type: 'record',
        description: 'A forum board definition inside the private forum Space (written by Owner or delegated Admins).',
        key: 'any',
        record: {
          type: 'object',
          required: ['slug', 'category', 'title', 'description', 'sortOrder', 'locked', 'createdAt', 'updatedAt'],
          properties: {
            slug: { type: 'string', maxLength: 64 },
            parentSlug: { type: 'string', maxLength: 64 },
            category: { type: 'string', maxLength: 80 },
            title: { type: 'string', maxLength: 120 },
            description: { type: 'string', maxLength: 400 },
            sortOrder: { type: 'integer', minimum: 0 },
            locked: { type: 'boolean' },
            nsfw: { type: 'boolean' },
            createdAt: { type: 'string', format: 'datetime' },
            updatedAt: { type: 'string', format: 'datetime' },
          },
        },
      },
    },
  },
  {
    lexicon: 1,
    id: 'agency.lastnpcalex.forum.topic',
    defs: {
      main: {
        type: 'record',
        description: 'A forum thread root topic inside the private forum Space.',
        key: 'tid',
        record: {
          type: 'object',
          required: ['boardSlug', 'title', 'body', 'createdAt'],
          properties: {
            boardSlug: { type: 'string', maxLength: 64 },
            title: { type: 'string', minLength: 1, maxLength: 200 },
            body: { type: 'string', minLength: 1, maxLength: 40000 },
            createdAt: { type: 'string', format: 'datetime' },
            updatedAt: { type: 'string', format: 'datetime' },
          },
        },
      },
    },
  },
  {
    lexicon: 1,
    id: 'agency.lastnpcalex.forum.post',
    defs: {
      main: {
        type: 'record',
        description: 'A reply post to a topic inside the private forum Space.',
        key: 'tid',
        record: {
          type: 'object',
          required: ['topicUri', 'boardSlug', 'body', 'createdAt'],
          properties: {
            topicUri: { type: 'string', format: 'at-uri' },
            boardSlug: { type: 'string', maxLength: 64 },
            body: { type: 'string', minLength: 1, maxLength: 40000 },
            quoteUri: { type: 'string', format: 'at-uri' },
            createdAt: { type: 'string', format: 'datetime' },
            updatedAt: { type: 'string', format: 'datetime' },
          },
        },
      },
    },
  },
  {
    lexicon: 1,
    id: 'agency.lastnpcalex.forum.profile',
    defs: {
      main: {
        type: 'record',
        description: 'Member profile, rank title, location, and classic forum signature.',
        key: 'literal:self',
        record: {
          type: 'object',
          required: ['updatedAt'],
          properties: {
            displayName: { type: 'string', maxLength: 80 },
            pronouns: { type: 'string', maxLength: 48 },
            isBot: {
              type: 'boolean',
              description: 'Voluntary self-applied bot / automated account label.',
            },
            botLabel: {
              type: 'string',
              maxLength: 48,
              description: 'Optional short bot role or operator note.',
            },
            title: { type: 'string', maxLength: 80 },
            signature: { type: 'string', maxLength: 1000 },
            location: { type: 'string', maxLength: 80 },
            avatarData: { type: 'string', maxLength: 68000 },
            avatarMime: { type: 'string', maxLength: 32 },
            prefs: { type: 'unknown', description: 'Optional forum-only aesthetic preferences.' },
            updatedAt: { type: 'string', format: 'datetime' },
          },
        },
      },
    },
  },
  {
    lexicon: 1,
    id: 'agency.lastnpcalex.forum.modAction',
    defs: {
      main: {
        type: 'record',
        description: 'Moderation action record written by Owner or delegated Admins in the forum Space.',
        key: 'tid',
        record: {
          type: 'object',
          required: ['action', 'targetUri', 'createdAt'],
          properties: {
            action: {
              type: 'string',
              enum: ['pin', 'unpin', 'announce', 'unannounce', 'lock', 'unlock', 'move', 'hide', 'unhide'],
            },
            targetUri: { type: 'string', format: 'at-uri' },
            targetBoardSlug: { type: 'string', maxLength: 64 },
            reason: { type: 'string', maxLength: 400 },
            createdAt: { type: 'string', format: 'datetime' },
          },
        },
      },
    },
  },
  {
    lexicon: 1,
    id: 'agency.lastnpcalex.forum.role',
    defs: {
      main: {
        type: 'record',
        description: 'Role assignment inside the private forum Space. Only role records written by the Space authority DID are honored.',
        key: 'any',
        record: {
          type: 'object',
          required: ['did', 'role', 'grantedBy', 'createdAt'],
          properties: {
            did: { type: 'string', format: 'did' },
            role: { type: 'string', enum: ['admin', 'member'] },
            grantedBy: { type: 'string', format: 'did' },
            createdAt: { type: 'string', format: 'datetime' },
          },
        },
      },
    },
  },
];
