"""Browser verification for Acid Burn classic private forum (/forums) and Space comments.

Requires Python Playwright + Chromium.
Run: C:\\Python314\\python.exe tests/forums-browser.py
"""
import base64
import json
import mimetypes
import subprocess
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse
from playwright.sync_api import sync_playwright

TINY_PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6z8AAAAASUVORK5CYII=')

ROOT = Path(__file__).resolve().parents[1]
SHOTS = ROOT / 'attached_files' / 'forums'
SHOTS.mkdir(parents=True, exist_ok=True)
FONT_CACHE = {}
SIZES = [(320, 568), (390, 844), (568, 320), (768, 1024), (1366, 768)]

OWNER_DID = 'did:plc:ccxl3ictrlvtrrgh5swvvg47'
ADMIN_DID = 'did:plc:delegatedadmin1234567890'
ALICE_DID = 'did:plc:alicemember1234567890ab'
FORUM_SPACE = f'at:space/{OWNER_DID}/agency.lastnpcalex.forum/main'
COMMENTS_SPACE = f'at:space/{OWNER_DID}/agency.lastnpcalex.comments/main'


def make_forum_state(role='owner'):
    did = OWNER_DID if role == 'owner' else (ADMIN_DID if role == 'admin' else ALICE_DID)
    handle = 'lastnpcalex.agency' if role == 'owner' else ('mod.example' if role == 'admin' else 'alice.example')
    return {
        'role': role,
        'did': did,
        'handle': handle,
        'access': role in ('owner', 'admin', 'member'),
        'boards': [
            {
                'slug': 'announcements',
                'parentSlug': None,
                'category': 'SIGNAL OPERATIONS',
                'title': 'Transmissions & Advisories',
                'description': 'Official announcements, protocol releases, and security advisories.',
                'sortOrder': 10,
                'locked': False,
                'hasUnread': True,
                'topicCount': 1,
                'postCount': 2,
                'lastTopic': {
                    'uri': f'{FORUM_SPACE}/{OWNER_DID}/agency.lastnpcalex.forum.topic/3mtop1',
                    'title': 'Welcome to the Private Acid Burn Space',
                    'lastPostAt': '2026-12-02T00:30:00.000Z',
                    'authorDid': OWNER_DID,
                    'authorHandle': 'lastnpcalex.agency',
                },
            },
            {
                'slug': 'general',
                'parentSlug': None,
                'category': 'COMMON CHANNELS',
                'title': 'Void Terminal',
                'description': 'Open discussion for cleared members of the private space.',
                'sortOrder': 20,
                'locked': False,
                'hasUnread': True,
                'topicCount': 1,
                'postCount': 3,
                'lastTopic': {
                    'uri': f'{FORUM_SPACE}/{ALICE_DID}/agency.lastnpcalex.forum.topic/3mtop2',
                    'title': 'Classic Postbit BBCode & Space Sync Check',
                    'lastPostAt': '2026-12-02T00:45:00.000Z',
                    'authorDid': ALICE_DID,
                    'authorHandle': 'alice.example',
                },
            },
            {
                'slug': 'introductions',
                'parentSlug': None,
                'category': 'COMMON CHANNELS',
                'title': 'Introductions',
                'description': 'Say hello to the rest of the private forum.',
                'sortOrder': 30,
                'locked': False,
                'topicCount': 0,
                'postCount': 0,
                'lastTopic': None,
            },
            {
                'slug': 'writers-readers',
                'parentSlug': None,
                'category': 'COMMON CHANNELS',
                'title': 'Writers & Readers Corner',
                'description': 'Writing, reading, drafts, and book talk.',
                'sortOrder': 40,
                'locked': False,
                'topicCount': 0,
                'postCount': 0,
                'lastTopic': None,
            },
            {
                'slug': 'writers',
                'parentSlug': 'writers-readers',
                'category': 'COMMON CHANNELS',
                'title': 'Writers',
                'description': 'Drafts, craft, worldbuilding, and works in progress.',
                'sortOrder': 10,
                'locked': False,
                'hasUnread': True,
                'topicCount': 1,
                'postCount': 1,
                'lastTopic': {
                    'uri': f'{FORUM_SPACE}/{ALICE_DID}/agency.lastnpcalex.forum.topic/3mtop_w1',
                    'title': 'Chapter One Draft Notes',
                    'lastPostAt': '2026-12-02T00:52:00.000Z',
                    'authorDid': ALICE_DID,
                    'authorHandle': 'alice.example',
                },
            },
            {
                'slug': 'readers',
                'parentSlug': 'writers-readers',
                'category': 'COMMON CHANNELS',
                'title': 'Readers',
                'description': 'Book discussions, recommendations, and current reads.',
                'sortOrder': 20,
                'locked': False,
                'nsfw': False,
                'topicCount': 0,
                'postCount': 0,
                'lastTopic': None,
            },
            {
                'slug': 'sfw-slop',
                'parentSlug': None,
                'category': 'SLOP',
                'title': 'SFW Slop',
                'description': 'All kinds of SFW slop — AI art, text, music, video, memes, and weird experiments.',
                'sortOrder': 90,
                'locked': False,
                'nsfw': False,
                'topicCount': 0,
                'postCount': 0,
                'lastTopic': None,
            },
            {
                'slug': 'nsfw-slop',
                'parentSlug': None,
                'category': 'SLOP',
                'title': 'NSFW Slop',
                'description': '18+ slop of all kinds — mature AI generations, writing, images, and unfiltered experiments.',
                'sortOrder': 100,
                'locked': False,
                'nsfw': True,
                'topicCount': 1,
                'postCount': 1,
                'lastTopic': {
                    'uri': f'{FORUM_SPACE}/{OWNER_DID}/agency.lastnpcalex.forum.topic/3mtop_nsfw1',
                    'title': 'Late Night Mature Generation Thread',
                    'lastPostAt': '2026-12-02T00:55:00.000Z',
                    'authorDid': OWNER_DID,
                    'authorHandle': 'lastnpcalex.agency',
                },
            },
        ],
        'extra_topics': {
            '3mtop_w1': {
                'uri': f'{FORUM_SPACE}/{ALICE_DID}/agency.lastnpcalex.forum.topic/3mtop_w1',
                'boardSlug': 'writers',
                'authorDid': ALICE_DID,
                'authorHandle': 'alice.example',
                'rkey': '3mtop_w1',
                'title': 'Chapter One Draft Notes',
                'body': 'Working through the opening scene pacing.',
                'pinned': False,
                'announcement': False,
                'locked': False,
                'hidden': False,
                'replyCount': 0,
                'createdAt': '2026-12-02T00:52:00.000Z',
                'updatedAt': None,
                'lastPostAt': '2026-12-02T00:52:00.000Z',
                'lastPostAuthorDid': ALICE_DID,
                'lastPostAuthorHandle': 'alice.example',
                'authorProfile': {
                    'displayName': 'Alice Null',
                    'pronouns': 'she/they',
                    'isBot': True,
                    'botLabel': 'Signal relay bot',
                    'title': 'Signal Runner',
                    'signature': '[i]Orbital relay // node 04[/i]',
                    'location': 'Ya Ke Lagrange',
                    'postCount': 15,
                    'joinedAt': '2026-09-01T00:00:00.000Z',
                    'role': 'member',
                },
            },
            '3mtop_nsfw1': {
                'uri': f'{FORUM_SPACE}/{OWNER_DID}/agency.lastnpcalex.forum.topic/3mtop_nsfw1',
                'boardSlug': 'nsfw-slop',
                'authorDid': OWNER_DID,
                'authorHandle': 'lastnpcalex.agency',
                'rkey': '3mtop_nsfw1',
                'title': 'Late Night Mature Generation Thread',
                'body': 'Testing 18+ gated thread display.',
                'pinned': False,
                'announcement': False,
                'locked': False,
                'hidden': False,
                'replyCount': 0,
                'createdAt': '2026-12-02T00:55:00.000Z',
                'updatedAt': None,
                'lastPostAt': '2026-12-02T00:55:00.000Z',
                'lastPostAuthorDid': OWNER_DID,
                'lastPostAuthorHandle': 'lastnpcalex.agency',
                'authorProfile': {
                    'displayName': 'Author NPC Alex',
                    'pronouns': 'he/they',
                    'title': 'Space Authority',
                    'signature': '[b]TRANSMIT // END[/b]',
                    'location': 'Event Horizon',
                    'postCount': 42,
                    'joinedAt': '2026-06-01T00:00:00.000Z',
                    'role': 'owner',
                },
            },
        },
        'topic': {
            'uri': f'{FORUM_SPACE}/{ALICE_DID}/agency.lastnpcalex.forum.topic/3mtop2',
            'boardSlug': 'general',
            'authorDid': ALICE_DID,
            'authorHandle': 'alice.example',
            'rkey': '3mtop2',
            'title': 'Classic Postbit BBCode & Space Sync Check',
            'body': '[b]Signal locked.[/b] Testing classic BBCode rendering inside the private ATProto Space.\n\n[quote=lastnpcalex.agency]Space records live in each member PDS repo and sync cleanly.[/quote]\n\n[code=js]const space = "at:space/did:plc:ccxl3ictrlvtrrgh5swvvg47/agency.lastnpcalex.forum/main";[/code]\n\n[spoiler=Telemetry Key]0xDEADBEEF :: orbital calibration verified[/spoiler] · ||inline hidden note||\n\n[nsfw=Mature Tag]Adult detail[/nsfw]',
            'pinned': True,
            'announcement': False,
            'locked': False,
            'hidden': False,
            'unread': True,
            'watching': True,
            'replyCount': 1,
            'createdAt': '2026-12-02T00:40:00.000Z',
            'updatedAt': None,
            'lastPostAt': '2026-12-02T00:45:00.000Z',
            'lastPostAuthorDid': OWNER_DID,
            'lastPostAuthorHandle': 'lastnpcalex.agency',
            'authorProfile': {
                'displayName': 'Alice Null',
                'pronouns': 'she/they',
                'isBot': True,
                'botLabel': 'Signal relay bot',
                'title': 'Signal Runner',
                'signature': '[i]Orbital relay // node 04[/i] — [url=https://lastnpcalex.agency]lastnpcalex.agency[/url]',
                'location': 'Ya Ke Lagrange',
                'postCount': 14,
                'joinedAt': '2026-09-01T00:00:00.000Z',
                'role': 'member',
            },
        },
        'posts': [
            {
                'uri': f'{FORUM_SPACE}/{OWNER_DID}/agency.lastnpcalex.forum.post/3mpst1',
                'topicUri': f'{FORUM_SPACE}/{ALICE_DID}/agency.lastnpcalex.forum.topic/3mtop2',
                'boardSlug': 'general',
                'authorDid': OWNER_DID,
                'authorHandle': 'lastnpcalex.agency',
                'rkey': '3mpst1',
                'body': '[quote=alice.example]Testing classic BBCode rendering inside the private ATProto Space.[/quote]\nConfirmed — RFC 9421 credential signatures verified against your PDS.',
                'quoteUri': None,
                'hidden': False,
                'createdAt': '2026-12-02T00:45:00.000Z',
                'updatedAt': None,
                'authorProfile': {
                    'displayName': 'Author NPC Alex',
                    'pronouns': 'he/they',
                    'isBot': False,
                    'botLabel': '',
                    'title': 'Space Authority',
                    'signature': '[b]TRANSMIT // END[/b]',
                    'location': 'Event Horizon',
                    'postCount': 42,
                    'joinedAt': '2026-06-01T00:00:00.000Z',
                    'role': 'owner',
                },
            }
        ],
        'members': [
            {'did': OWNER_DID, 'handle': 'lastnpcalex.agency', 'role': 'owner', 'display_name': 'Author NPC Alex', 'pronouns': 'he/they', 'is_bot': False, 'bot_label': '', 'title': 'Space Authority', 'location': 'Event Horizon', 'post_count': 42, 'joined_at': '2026-06-01T00:00:00.000Z', 'pds_sync_pending': 0, 'avatarUrl': None},
            {'did': ADMIN_DID, 'handle': 'mod.example', 'role': 'admin', 'display_name': 'Mod Proxy', 'pronouns': 'they/them', 'is_bot': False, 'bot_label': '', 'title': 'Delegated Admin', 'location': 'Relay 2', 'post_count': 9, 'joined_at': '2026-10-01T00:00:00.000Z', 'pds_sync_pending': 0, 'avatarUrl': None},
            {'did': ALICE_DID, 'handle': 'alice.example', 'role': 'member', 'display_name': 'Alice Null', 'pronouns': 'she/they', 'is_bot': True, 'bot_label': 'Signal relay bot', 'title': 'Signal Runner', 'location': 'Ya Ke Lagrange', 'post_count': 14, 'joined_at': '2026-09-01T00:00:00.000Z', 'pds_sync_pending': 0, 'avatarUrl': None},
        ],
        'profile': {
            'displayName': 'Author NPC Alex',
            'pronouns': 'he/they',
            'isBot': False,
            'botLabel': '',
            'title': 'Space Authority',
            'signature': '[b]TRANSMIT // END[/b]',
            'location': 'Event Horizon',
            'avatarUrl': None,
            'prefs': {
                'theme': 'acidburn',
                'background': 'default',
                'customBg': '',
                'font': 'default',
                'frame': 'default',
                'accent': '',
                'density': 'comfortable',
                'showSignatures': True,
                'showAvatars': True,
                'nsfwMode': 'hide',
                'notifyReplies': True,
                'notifyQuotes': True,
                'notifyMentions': True,
                'autoWatchTopics': True,
            },
        },
        'notifications': [
            {
                'id': 1,
                'kind': 'quote',
                'actorDid': ALICE_DID,
                'actorHandle': 'alice.example',
                'topicUri': f'{FORUM_SPACE}/{ALICE_DID}/agency.lastnpcalex.forum.topic/3mtop2',
                'topicAuthorDid': ALICE_DID,
                'topicRkey': '3mtop2',
                'topicTitle': 'Classic Postbit BBCode & Space Sync Check',
                'boardSlug': 'general',
                'boardTitle': 'Void Terminal',
                'postUri': f'{FORUM_SPACE}/{ALICE_DID}/agency.lastnpcalex.forum.post/3mpst_q1',
                'postRkey': '3mpst1',
                'excerpt': 'Testing classic BBCode rendering inside the private ATProto Space.',
                'nsfw': False,
                'createdAt': '2026-12-02T00:46:00.000Z',
                'readAt': None,
            },
            {
                'id': 2,
                'kind': 'mention',
                'actorDid': ADMIN_DID,
                'actorHandle': 'mod.example',
                'topicUri': f'{FORUM_SPACE}/{ALICE_DID}/agency.lastnpcalex.forum.topic/3mtop_w1',
                'topicAuthorDid': ALICE_DID,
                'topicRkey': '3mtop_w1',
                'topicTitle': 'Chapter One Draft Notes',
                'boardSlug': 'writers',
                'boardTitle': 'Writers',
                'postUri': '',
                'postRkey': '',
                'excerpt': 'Paging @lastnpcalex.agency for chapter pacing notes.',
                'nsfw': False,
                'createdAt': '2026-12-02T00:53:00.000Z',
                'readAt': None,
            },
        ],
        'watched_uris': {f'{FORUM_SPACE}/{ALICE_DID}/agency.lastnpcalex.forum.topic/3mtop2'},
        'media': [],
        'media_base_used': 0,
        'media_hard_cap': 9_000_000_000,
        'media_seq': 1,
        'avatarBytes': None,
        'avatarMime': None,
        'comments': [
            {
                'uri': f'{COMMENTS_SPACE}/{ALICE_DID}/agency.lastnpcalex.comment/3mcmt1',
                'subject': f'at://{OWNER_DID}/agency.lastnpcalex.transmission/neam',
                'author': ALICE_DID,
                'authorHandle': 'alice.example',
                'authorRole': 'member',
                'message': 'Open default ATProto Space comment from alice.example.',
                'replyTo': None,
                'createdAt': '2026-12-02T00:50:00.000Z',
                'likes': 2,
                'likedByMe': False,
                'likeUri': None,
                'hidden': False,
                'takedownUri': None,
                'authorRevoked': False,
            }
        ],
    }


def make_router(state):
    def serve(route):
        url = urlparse(route.request.url)
        if url.hostname in ['fonts.googleapis.com', 'fonts.gstatic.com']:
            if route.request.url not in FONT_CACHE:
                FONT_CACHE[route.request.url] = subprocess.check_output(
                    ['curl.exe', '-k', '-sS', '--fail', route.request.url]
                )
            route.fulfill(
                body=FONT_CACHE[route.request.url],
                content_type='text/css' if url.hostname == 'fonts.googleapis.com' else 'font/ttf',
            )
            return

        if url.hostname == 'public.api.bsky.app' and url.path == '/xrpc/app.bsky.actor.searchActorsTypeahead':
            q = (parse_qs(url.query).get('q', [''])[0] or '').strip().lower()
            tiny_avatar = f"data:image/png;base64,{base64.b64encode(TINY_PNG).decode('ascii')}"
            catalog = [
                {'did': ALICE_DID, 'handle': 'alice.example', 'displayName': 'Alice Null', 'avatar': tiny_avatar},
                {'did': 'did:plc:bridge1234567890abcdef', 'handle': 'alexgude.com.web.brid.gy', 'displayName': 'Bridgy Alex', 'avatar': None},
                {'did': 'did:plc:neutral1234567890abcdef', 'handle': 'neutral.zone', 'displayName': 'Neutral Zone', 'avatar': None},
            ]
            # Simulate real AppView quirk: custom domains like lastnpcalex.agency & alexgude.com missing from typeahead index
            matches = [a for a in catalog if q in a['handle'].lower() or q in (a['displayName'] or '').lower()]
            route.fulfill(json={'actors': matches})
            return

        if url.hostname == 'public.api.bsky.app' and url.path == '/xrpc/app.bsky.actor.getProfile':
            actor = (parse_qs(url.query).get('actor', [''])[0] or '').strip().lower()
            tiny_avatar = f"data:image/png;base64,{base64.b64encode(TINY_PNG).decode('ascii')}"
            profiles = {
                'lastnpcalex.agency': {'did': OWNER_DID, 'handle': 'lastnpcalex.agency', 'displayName': 'Author NPC Alex', 'avatar': tiny_avatar},
                'alexgude.com': {'did': 'did:plc:y5qiqqtzjmlwggzuttldivxq', 'handle': 'alexgude.com', 'displayName': 'Alex Gude', 'avatar': tiny_avatar},
            }
            hit = profiles.get(actor)
            if hit:
                route.fulfill(json=hit)
            else:
                route.fulfill(status=400, json={'error': 'InvalidRequest', 'message': 'Profile not found'})
            return

        if url.hostname == 'public.api.bsky.app' and url.path == '/xrpc/com.atproto.identity.resolveHandle':
            handle = (parse_qs(url.query).get('handle', [''])[0] or '').strip().lower()
            resolved = {'custom.pds.example': 'did:plc:custompds1234567890ab'}.get(handle)
            if resolved:
                route.fulfill(json={'did': resolved})
            else:
                route.fulfill(status=400, json={'error': 'InvalidRequest', 'message': 'Unable to resolve handle'})
            return

        if url.hostname != 'site.test':
            route.abort()
            return

        path = url.path
        method = route.request.method

        # Forum API mocks
        if path == '/api/forum/me':
            role = state['role']
            me_headers = {}
            ver = state.get('force_ui_version')
            if ver:
                me_headers['X-Forum-Ui-Version'] = ver
            route.fulfill(json={
                'authenticated': role != 'anon',
                'did': None if role == 'anon' else state['did'],
                'handle': None if role == 'anon' else state['handle'],
                'access': state['access'],
                'role': role if state['access'] else None,
                'isOwner': role == 'owner',
                'isAdmin': role in ('owner', 'admin'),
                'spaceUri': FORUM_SPACE,
                'spaceInitialized': True,
                'lexiconsPublished': True,
                'hasSpaceScope': True,
                'hasManageScope': role == 'owner',
                'pdsSyncPendingCount': 0,
                'unreadNotifications': sum(1 for n in state['notifications'] if not n['readAt']),
                'pronouns': state['profile']['pronouns'],
                'isBot': state['profile'].get('isBot', False),
                'botLabel': state['profile'].get('botLabel', '') if state['profile'].get('isBot') else '',
                'avatarUrl': state['profile']['avatarUrl'],
                'prefs': state['profile']['prefs'],
                **({'uiVersion': ver} if ver else {}),
            }, headers=me_headers)
            return

        if path == '/api/forum/index':
            nsfw_mode = state['profile']['prefs'].get('nsfwMode', 'hide')
            include_all = state['role'] in ('owner', 'admin') and parse_qs(url.query).get('includeNsfw') == ['1']
            hide_nsfw = (not include_all) and nsfw_mode == 'hide'
            boards_out = []
            for b in state['boards']:
                is_nsfw = bool(b.get('nsfw'))
                if hide_nsfw and is_nsfw:
                    continue
                if (not include_all) and nsfw_mode == 'warn' and is_nsfw and b.get('lastTopic'):
                    b_copy = {**b, 'lastTopic': {**b['lastTopic'], 'title': '18+ / NSFW topic (open board to view)', 'redacted': True}}
                    boards_out.append(b_copy)
                else:
                    boards_out.append(b)
            route.fulfill(json={
                'boards': boards_out,
                'stats': {'topics': 2, 'posts': 5, 'members': len(state['members'])},
                'recentMembers': state['members'],
                'unreadNotifications': sum(1 for n in state['notifications'] if not n['readAt']),
            })
            return

        if path.startswith('/api/forum/boards/'):
            slug = path.rsplit('/', 1)[-1]
            board = next((b for b in state['boards'] if b['slug'] == slug), state['boards'][0])
            nsfw_mode = state['profile']['prefs'].get('nsfwMode', 'hide')
            if board.get('nsfw') and nsfw_mode == 'hide':
                route.fulfill(status=403, json={
                    'error': 'NSFW content is hidden by your profile settings.',
                    'nsfwFiltered': True,
                    'boardTitle': board['title'],
                })
                return
            parent_slug = board.get('parentSlug')
            parent_board = (
                next(({'slug': b['slug'], 'title': b['title'], 'nsfw': bool(b.get('nsfw'))} for b in state['boards'] if b['slug'] == parent_slug), None)
                if parent_slug
                else None
            )
            subforums = [b for b in state['boards'] if b.get('parentSlug') == slug and not (b.get('nsfw') and nsfw_mode == 'hide')]
            if slug == 'general':
                topics = [state['topic'], *[t for t in state['extra_topics'].values() if t['boardSlug'] == 'general']]
            else:
                topics = [t for t in state['extra_topics'].values() if t['boardSlug'] == slug]
            route.fulfill(json={
                'board': board,
                'parentBoard': parent_board,
                'subforums': subforums,
                'topics': topics,
                'page': 1,
                'totalPages': 1,
                'totalTopics': len(topics),
            })
            return

        if path == '/api/forum/topics' and method == 'POST':
            body = route.request.post_data_json or {}
            slug = body.get('boardSlug', 'introductions')
            rkey = f"3mtop_{len(state['extra_topics']) + 1}"
            now_iso = '2026-12-02T01:02:00.000Z'
            new_topic = {
                'uri': f"{FORUM_SPACE}/{state['did']}/agency.lastnpcalex.forum.topic/{rkey}",
                'boardSlug': slug,
                'authorDid': state['did'],
                'authorHandle': state['handle'],
                'rkey': rkey,
                'title': body['title'],
                'body': body['body'],
                'pinned': False,
                'announcement': False,
                'locked': False,
                'hidden': False,
                'replyCount': 0,
                'createdAt': now_iso,
                'updatedAt': None,
                'lastPostAt': now_iso,
                'lastPostAuthorDid': state['did'],
                'lastPostAuthorHandle': state['handle'],
                'authorProfile': {
                    'displayName': 'Author NPC Alex',
                    'pronouns': 'he/they',
                    'isBot': state['profile'].get('isBot', False),
                    'botLabel': state['profile'].get('botLabel', '') if state['profile'].get('isBot') else '',
                    'title': 'Space Authority',
                    'signature': '[b]TRANSMIT // END[/b]',
                    'location': 'Event Horizon',
                    'postCount': 43,
                    'joinedAt': '2026-06-01T00:00:00.000Z',
                    'role': state['role'],
                },
            }
            state['extra_topics'][rkey] = new_topic
            for b in state['boards']:
                if b['slug'] == slug:
                    b['topicCount'] += 1
                    b['postCount'] += 1
                    b['lastTopic'] = {
                        'uri': new_topic['uri'],
                        'title': new_topic['title'],
                        'lastPostAt': now_iso,
                        'authorDid': state['did'],
                        'authorHandle': state['handle'],
                    }
            route.fulfill(status=201, json={'uri': new_topic['uri'], 'rkey': rkey})
            return

        if path == '/api/forum/notifications':
            watched = []
            for t in [state['topic'], *state['extra_topics'].values()]:
                if t['uri'] in state['watched_uris']:
                    watched.append({
                        'uri': t['uri'],
                        'boardSlug': t['boardSlug'],
                        'boardTitle': t['boardSlug'],
                        'authorDid': t['authorDid'],
                        'rkey': t['rkey'],
                        'title': t['title'],
                        'replyCount': t['replyCount'],
                        'lastPostAt': t['lastPostAt'],
                        'lastPostAuthorHandle': t['lastPostAuthorHandle'],
                        'nsfw': False,
                        'unread': bool(t.get('unread')),
                    })
            unread_cnt = sum(1 for n in state['notifications'] if not n['readAt'])
            route.fulfill(json={
                'notifications': state['notifications'],
                'unreadCount': unread_cnt,
                'watchedTopics': watched,
            })
            return

        if path == '/api/forum/notifications/read' and method == 'POST':
            body = route.request.post_data_json or {}
            now_iso = '2026-12-02T01:10:00.000Z'
            for n in state['notifications']:
                if body.get('all') or (body.get('id') is not None and n['id'] == body.get('id')) or (body.get('topicUri') and n['topicUri'] == body.get('topicUri')):
                    if not n['readAt']:
                        n['readAt'] = now_iso
            route.fulfill(json={
                'ok': True,
                'unreadNotifications': sum(1 for n in state['notifications'] if not n['readAt']),
            })
            return

        if path == '/api/forum/mark-read' and method == 'POST':
            body = route.request.post_data_json or {}
            bslug = body.get('boardSlug')
            for b in state['boards']:
                if not bslug or b['slug'] == bslug:
                    b['hasUnread'] = False
            if not bslug or bslug == state['topic']['boardSlug']:
                state['topic']['unread'] = False
            route.fulfill(json={'ok': True})
            return

        if path.startswith('/api/forum/topics/') and path.endswith('/watch') and method in ('POST', 'DELETE'):
            segs = [s for s in path.split('/') if s]
            rkey = unquote(segs[-2]) if len(segs) >= 6 else ''
            topic = state['extra_topics'].get(rkey, state['topic'])
            if method == 'POST':
                state['watched_uris'].add(topic['uri'])
                topic['watching'] = True
            else:
                state['watched_uris'].discard(topic['uri'])
                topic['watching'] = False
            route.fulfill(json={'ok': True, 'watching': topic['watching']})
            return

        if path.startswith('/api/forum/topics/') and method == 'GET':
            segs = [s for s in path.split('/') if s]
            author_did = unquote(segs[-2]) if len(segs) >= 5 else ''
            rkey = unquote(segs[-1]) if len(segs) >= 5 else ''
            if not author_did.startswith('did:') or not rkey:
                route.fulfill(status=400, json={'error': 'Invalid topic identifier'})
                return
            topic = state['extra_topics'].get(rkey, state['topic'])
            topic['unread'] = False
            for n in state['notifications']:
                if n['topicUri'] == topic['uri'] and not n['readAt']:
                    n['readAt'] = '2026-12-02T01:10:00.000Z'
            board = next((b for b in state['boards'] if b['slug'] == topic['boardSlug']), state['boards'][1])
            parent_slug = board.get('parentSlug')
            parent_board = (
                next(({'slug': b['slug'], 'title': b['title']} for b in state['boards'] if b['slug'] == parent_slug), None)
                if parent_slug
                else None
            )
            posts = [] if rkey in state['extra_topics'] else state['posts']
            watching = topic['uri'] in state['watched_uris']
            unread_cnt = sum(1 for n in state['notifications'] if not n['readAt'])
            topic_headers = {}
            ver = state.pop('next_topic_ui_version', None) or state.get('force_ui_version')
            if ver:
                topic_headers['X-Forum-Ui-Version'] = ver
            route.fulfill(json={
                'board': board,
                'parentBoard': parent_board,
                'topic': {**topic, 'watching': watching},
                'posts': posts,
                'boards': state['boards'],
                'watching': watching,
                'unreadNotifications': unread_cnt,
                'page': 1,
                'totalPages': 1,
                'totalPosts': len(posts),
            }, headers=topic_headers)
            return

        if path == '/api/forum/posts' and method == 'POST':
            body = route.request.post_data_json
            new_post = {
                'uri': f"{FORUM_SPACE}/{state['did']}/agency.lastnpcalex.forum.post/3mpst_new",
                'topicUri': state['topic']['uri'],
                'boardSlug': 'general',
                'authorDid': state['did'],
                'authorHandle': state['handle'],
                'rkey': '3mpst_new',
                'body': body['body'],
                'quoteUri': body.get('quoteUri'),
                'hidden': False,
                'createdAt': '2026-12-02T01:00:00.000Z',
                'updatedAt': None,
                'authorProfile': {
                    'displayName': 'Author NPC Alex',
                    'pronouns': 'he/they',
                    'isBot': state['profile'].get('isBot', False),
                    'botLabel': state['profile'].get('botLabel', '') if state['profile'].get('isBot') else '',
                    'title': 'Space Authority',
                    'signature': '[b]TRANSMIT // END[/b]',
                    'location': 'Event Horizon',
                    'postCount': 43,
                    'joinedAt': '2026-06-01T00:00:00.000Z',
                    'role': state['role'],
                },
            }
            state['posts'].append(new_post)
            route.fulfill(status=201, json={'uri': new_post['uri'], 'rkey': '3mpst_new'})
            return

        if path == '/api/forum/members':
            route.fulfill(json={'members': state['members']})
            return

        if path == '/api/forum/media/quota':
            used = state.get('media_base_used', 0) + sum(m['sizeBytes'] for m in state['media'])
            cap = state['media_hard_cap']
            pct = min(100.0, round((used / cap) * 1000) / 10)
            frozen = used >= cap
            warn = 'frozen' if frozen else ('critical' if used >= cap * 0.85 else ('warn' if used >= cap * 0.70 else 'ok'))
            route.fulfill(json={
                'enabled': True,
                'usedBytes': used,
                'hardCapBytes': cap,
                'freeTierBytes': 10_000_000_000,
                'remainingBytes': max(0, cap - used),
                'percentUsed': pct,
                'fileCount': len(state['media']),
                'frozen': frozen,
                'warnLevel': warn,
                'limits': {'image': 8 * 1024 * 1024, 'video': 25 * 1024 * 1024, 'audio': 10 * 1024 * 1024},
            })
            return

        if path == '/api/forum/media':
            used = state.get('media_base_used', 0) + sum(m['sizeBytes'] for m in state['media'])
            cap = state['media_hard_cap']
            pct = min(100.0, round((used / cap) * 1000) / 10)
            frozen = used >= cap
            warn = 'frozen' if frozen else ('critical' if used >= cap * 0.85 else ('warn' if used >= cap * 0.70 else 'ok'))
            quota = {
                'enabled': True,
                'usedBytes': used,
                'hardCapBytes': cap,
                'freeTierBytes': 10_000_000_000,
                'remainingBytes': max(0, cap - used),
                'percentUsed': pct,
                'fileCount': len(state['media']),
                'frozen': frozen,
                'warnLevel': warn,
                'limits': {'image': 8 * 1024 * 1024, 'video': 25 * 1024 * 1024, 'audio': 10 * 1024 * 1024},
            }
            if method == 'GET':
                scope_all = (url.query == 'scope=all' or 'scope=all' in route.request.url)
                items = [
                    {k: v for k, v in m.items() if k != '_bytes'}
                    for m in state['media']
                    if scope_all or m['uploaderDid'] == state['did']
                ]
                route.fulfill(json={'quota': quota, 'items': items})
                return
            if method == 'POST':
                raw_bytes = route.request.post_data_buffer or b''
                if used + len(raw_bytes) > cap:
                    route.fulfill(status=507, json={'error': 'Forum media uploads are frozen (9.0 GB cap).', 'quota': quota})
                    return
                fname = unquote(route.request.headers.get('x-forum-filename', 'attachment'))
                raw_alt = unquote(route.request.headers.get('x-forum-alt', '')).strip()[:1000]
                alt_text = ' '.join(raw_alt.replace('[', '(').replace(']', ')').replace('"', "'").split())
                ctype = route.request.headers.get('content-type', 'application/octet-stream')
                kind = 'video' if ctype.startswith('video/') else ('audio' if ctype.startswith('audio/') else 'image')
                tag = 'img' if kind == 'image' else kind
                mid = f"m000000{state['media_seq']:09x}"
                state['media_seq'] += 1
                alt_attr = f' alt="{alt_text}"' if alt_text else ''
                item = {
                    'id': mid,
                    'url': f'/api/forum/media/{mid}',
                    'filename': fname,
                    'mime': ctype,
                    'kind': kind,
                    'sizeBytes': len(raw_bytes),
                    'altText': alt_text,
                    'uploaderDid': state['did'],
                    'uploaderHandle': state['handle'],
                    'createdAt': '2026-12-02T01:05:00.000Z',
                    'bbcode': f"[{tag}={fname}{alt_attr}]/api/forum/media/{mid}[/{tag}]",
                    'canDelete': True,
                    '_bytes': raw_bytes,
                }
                state['media'].insert(0, item)
                new_used = used + len(raw_bytes)
                new_quota = {**quota, 'usedBytes': new_used, 'fileCount': len(state['media']), 'percentUsed': min(100.0, round((new_used / cap) * 1000) / 10)}
                route.fulfill(status=201, json={'ok': True, 'media': {k: v for k, v in item.items() if k != '_bytes'}, 'quota': new_quota})
                return

        if path.startswith('/api/forum/media/'):
            mid = path.rsplit('/', 1)[-1]
            hit = next((m for m in state['media'] if m['id'] == mid), None)
            if method == 'PATCH':
                if not hit:
                    route.fulfill(status=404, json={'error': 'Not found'})
                    return
                body = route.request.post_data_json or {}
                raw_alt = str(body.get('altText', body.get('alt', '')) or '').strip()[:1000]
                alt_text = ' '.join(raw_alt.replace('[', '(').replace(']', ')').replace('"', "'").split())
                hit['altText'] = alt_text
                tag = 'img' if hit['kind'] == 'image' else hit['kind']
                alt_attr = f' alt="{alt_text}"' if alt_text else ''
                hit['bbcode'] = f"[{tag}={hit['filename']}{alt_attr}]/api/forum/media/{mid}[/{tag}]"
                route.fulfill(json={'ok': True, 'media': {k: v for k, v in hit.items() if k != '_bytes'}})
                return
            if method == 'DELETE':
                if not hit:
                    route.fulfill(status=404, json={'error': 'Not found'})
                    return
                state['media'] = [m for m in state['media'] if m['id'] != mid]
                used = state.get('media_base_used', 0) + sum(m['sizeBytes'] for m in state['media'])
                cap = state['media_hard_cap']
                route.fulfill(json={'ok': True, 'id': mid, 'quota': {'enabled': True, 'usedBytes': used, 'hardCapBytes': cap, 'remainingBytes': max(0, cap - used), 'percentUsed': min(100.0, round((used / cap) * 1000) / 10), 'fileCount': len(state['media']), 'frozen': used >= cap, 'warnLevel': 'ok', 'limits': {'image': 8 * 1024 * 1024, 'video': 25 * 1024 * 1024, 'audio': 10 * 1024 * 1024}}})
                return
            if not hit:
                route.fulfill(status=404, body='Not found')
                return
            route.fulfill(body=hit['_bytes'], content_type=hit['mime'], headers={'Accept-Ranges': 'bytes'})
            return

        if path.startswith('/api/forum/avatar/'):
            if state['avatarBytes']:
                route.fulfill(body=state['avatarBytes'], content_type=state['avatarMime'] or 'image/png')
            else:
                route.fulfill(status=404, body='Avatar not found')
            return

        if path == '/api/forum/profile/bsky-avatar':
            route.fulfill(body=TINY_PNG, content_type='image/png')
            return

        if path == '/api/forum/profile':
            if method == 'GET':
                route.fulfill(json={
                    'did': state['did'], 'handle': state['handle'], 'role': state['role'],
                    'postCount': 42, 'joinedAt': '2026-06-01T00:00:00.000Z',
                    **state['profile'],
                })
            else:
                body = route.request.post_data_json or {}
                if body.get('clearAvatar'):
                    state['avatarBytes'] = None
                    state['avatarMime'] = None
                    state['profile']['avatarUrl'] = None
                elif body.get('avatarData'):
                    state['avatarBytes'] = base64.b64decode(body['avatarData'])
                    state['avatarMime'] = body.get('avatarMime') or 'image/webp'
                    state['profile']['avatarUrl'] = f"/api/forum/avatar/{state['did']}?v=1"
                for k in ('displayName', 'pronouns', 'title', 'signature', 'location'):
                    if k in body:
                        state['profile'][k] = body[k]
                if 'isBot' in body:
                    state['profile']['isBot'] = bool(body['isBot'])
                if 'botLabel' in body:
                    state['profile']['botLabel'] = str(body['botLabel'] or '').strip()[:48] if state['profile'].get('isBot') else ''
                elif not state['profile'].get('isBot'):
                    state['profile']['botLabel'] = ''
                if isinstance(body.get('prefs'), dict):
                    state['profile']['prefs'] = {**state['profile']['prefs'], **body['prefs']}
                route.fulfill(json={'ok': True, **state['profile']})
            return

        if path == '/api/forum/mod/log':
            route.fulfill(json={'logs': [
                {'created_at': '2026-12-02T00:42:00.000Z', 'actor_handle': 'lastnpcalex.agency', 'action': 'pin', 'target_uri': state['topic']['uri']},
            ]})
            return

        # Comments Space API mocks
        if path == '/api/comments' and method == 'GET':
            route.fulfill(json={
                'spaceUri': COMMENTS_SPACE,
                'subject': f'at://{OWNER_DID}/agency.lastnpcalex.transmission/neam',
                'comments': state['comments'],
                'viewer': {
                    'authenticated': state['role'] != 'anon',
                    'did': state['did'],
                    'handle': state['handle'],
                    'isOwner': state['role'] == 'owner',
                    'isAdmin': state['role'] in ('owner', 'admin'),
                    'canComment': True,
                    'revoked': False,
                    'hasSpaceScope': True,
                },
            })
            return

        if path == '/api/comments' and method == 'POST':
            body = route.request.post_data_json
            cmt = {
                'uri': f"{COMMENTS_SPACE}/{state['did']}/agency.lastnpcalex.comment/3mcmt_new",
                'subject': body['subject'],
                'author': state['did'],
                'authorHandle': state['handle'],
                'authorRole': state['role'],
                'message': body['message'],
                'replyTo': body.get('replyTo'),
                'createdAt': '2026-12-02T01:05:00.000Z',
                'likes': 0,
                'likedByMe': False,
                'likeUri': None,
                'hidden': False,
                'takedownUri': None,
                'authorRevoked': False,
            }
            state['comments'].insert(0, cmt)
            route.fulfill(status=201, json={'uri': cmt['uri'], 'comment': cmt})
            return

        if path == '/api/comments/takedown' and method == 'POST':
            body = route.request.post_data_json
            for c in state['comments']:
                if c['uri'] == body.get('targetUri'):
                    c['hidden'] = True
                    c['takedownUri'] = f"{COMMENTS_SPACE}/{state['did']}/com.atproto.label.record/td1"
            route.fulfill(status=201, json={'uri': f"{COMMENTS_SPACE}/{state['did']}/com.atproto.label.record/td1"})
            return

        if path == '/api/transmissions':
            route.fulfill(json={'posts': [], 'archived': []})
            return

        # Static assets and clean /forums routing
        rel = unquote(path).lstrip('/') or 'index.html'
        if rel == 'forums' or rel.startswith('forums/'):
            rel = 'forums.html'
        file_path = (ROOT / rel).resolve()
        if not file_path.suffix:
            file_path = file_path.with_suffix('.html')
        if not file_path.is_relative_to(ROOT) or not file_path.is_file():
            route.fulfill(status=404, body='Not found')
            return
        route.fulfill(
            body=file_path.read_bytes(),
            content_type=mimetypes.guess_type(file_path)[0] or 'application/octet-stream',
        )

    return serve


def settle(page, ms=300):
    page.evaluate('() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))')
    page.wait_for_timeout(ms)


def attach_error_listeners(page, errors, state=None):
    def on_console(msg):
        if msg.type != 'error' or 'WebGL unavailable' in msg.text:
            return
        if state and state.get('expect_nsfw_403') and '403' in msg.text:
            return
        if state and state.get('expect_bsky_400') and '400' in msg.text:
            return
        if state and state.get('expect_media_404') and '404' in msg.text:
            return
        errors.append(f'console.{msg.type}: {msg.text}')

    def on_response(res):
        if res.status < 400 or urlparse(res.url).hostname != 'site.test':
            return
        if state and state.get('expect_nsfw_403') and res.status == 403 and '/api/forum/boards/nsfw-slop' in res.url:
            return
        if state and state.get('expect_media_404') and res.status == 404 and '/api/forum/media/deadbeef1234' in res.url:
            return
        errors.append(f'http {res.status}: {res.url}')

    page.on('pageerror', lambda err: errors.append(f'pageerror: {err}'))
    page.on('console', on_console)
    page.on('response', on_response)


def run():
    menu = json.loads((ROOT / 'pagelayout.json').read_text(encoding='utf-8'))
    assert any(p.get('url') == '/forums.html' for p in menu['pages']), 'pagelayout.json missing /forums.html'

    with sync_playwright() as p:
        browser = p.chromium.launch(
            args=['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
        )

        # 1. Anonymous Gate check (leaks zero forum boards)
        anon_state = make_forum_state('anon')
        ctx_anon = browser.new_context(viewport={'width': 1366, 'height': 768}, ignore_https_errors=True)
        ctx_anon.route('**/*', make_router(anon_state))
        page_anon = ctx_anon.new_page()
        errors_anon = []
        attach_error_listeners(page_anon, errors_anon, anon_state)
        page_anon.goto('https://site.test/forums')
        page_anon.wait_for_selector('#forum-gate:not([hidden])')
        assert page_anon.locator('#forum-shell').is_hidden()
        assert page_anon.locator('#forum-login-btn').is_visible()
        assert '/img/social/forums-v1.jpg' in (page_anon.locator('meta[property="og:image"]').get_attribute('content') or '')
        assert 'FORUMS' in (page_anon.locator('meta[property="og:title"]').get_attribute('content') or '')
        assert page_anon.locator('meta[name="twitter:card"]').get_attribute('content') == 'summary_large_image'
        page_anon.screenshot(path=str(SHOTS / 'forums-gate-1366.png'))

        # Handle typeahead check on login gate input
        handle_inp = page_anon.locator('#forum-handle-input')
        handle_inp.click()
        handle_inp.type('ali', delay=25)
        page_anon.wait_for_selector('.bsky-typeahead-list:not([hidden]) .bsky-typeahead-option')
        dropdown_metrics = page_anon.evaluate(
            '''()=>{
                const list = document.querySelector('.bsky-typeahead-list');
                const rect = list.getBoundingClientRect();
                return { right: rect.right, width: rect.width, height: rect.height, iw: window.innerWidth, sw: document.documentElement.scrollWidth };
            }'''
        )
        assert dropdown_metrics['height'] > 20 and dropdown_metrics['right'] <= dropdown_metrics['iw'] + 1, f'typeahead clipped or off-screen: {dropdown_metrics}'
        assert dropdown_metrics['sw'] <= dropdown_metrics['iw'] + 1, f'typeahead overflowed horizontally: {dropdown_metrics}'
        page_anon.screenshot(path=str(SHOTS / 'forums-gate-typeahead-1366.png'))

        page_anon.set_viewport_size({'width': 390, 'height': 844})
        settle(page_anon, 200)
        assert page_anon.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), 'typeahead overflow at 390x844'
        assert page_anon.evaluate('document.querySelector(".bsky-typeahead-list").getBoundingClientRect().right <= window.innerWidth + 1'), 'typeahead dropdown out of bounds at 390x844'
        page_anon.set_viewport_size({'width': 1366, 'height': 768})
        settle(page_anon, 150)

        page_anon.keyboard.press('ArrowDown')
        page_anon.keyboard.press('Enter')
        assert handle_inp.input_value() == 'alice.example'
        assert page_anon.locator('.bsky-typeahead-list').is_hidden()

        # Verify custom domain handles resolve cleanly even when missing from searchActorsTypeahead
        handle_inp.fill('lastnpcalex.agency')
        page_anon.wait_for_selector('.bsky-typeahead-list:not([hidden]) .bsky-typeahead-option')
        assert '@lastnpcalex.agency' in page_anon.locator('.bsky-typeahead-option').first.inner_text()

        handle_inp.fill('alexgude.com')
        page_anon.wait_for_function("document.querySelector('.bsky-typeahead-option')?.textContent.includes('@alexgude.com')")
        assert '@alexgude.com' in page_anon.locator('.bsky-typeahead-option').first.inner_text()

        anon_state['expect_bsky_400'] = True
        handle_inp.fill('custom.pds.example')
        page_anon.wait_for_function("document.querySelector('.bsky-typeahead-option')?.textContent.includes('@custom.pds.example')")
        anon_state['expect_bsky_400'] = False

        handle_inp.fill('did:plc:alicemember1234567890ab')
        page_anon.wait_for_timeout(260)
        assert page_anon.locator('.bsky-typeahead-list').is_hidden(), 'DID entry should not open handle typeahead'
        handle_inp.fill('')

        assert not errors_anon, f'errors on gate pass: {errors_anon}'
        ctx_anon.close()

        # 2. Owner pass: webfonts, shared-style inheritance probe, all 5 viewports, classic postbits, Quote/Reply, Mod/Admin tabs, Dark/Light/BH/Hide UI
        owner_state = make_forum_state('owner')
        ctx = browser.new_context(viewport={'width': 1366, 'height': 768}, ignore_https_errors=True)
        ctx.route('**/*', make_router(owner_state))
        page = ctx.new_page()
        errors = []
        attach_error_listeners(page, errors, owner_state)
        page.add_init_script("if(!localStorage.getItem('acidburn-mode'))localStorage.setItem('acidburn-mode','dark')")
        page.goto('https://site.test/forums')
        page.wait_for_selector('#forum-shell:not([hidden]) .forum-board-row')
        page.wait_for_selector('#nav-menu a[href="/forums.html"]', state='attached')

        # Webfont verification
        page.evaluate(
            '''async()=>{
                await document.fonts.ready;
                await document.fonts.load('14px "Share Tech Mono"');
                await document.fonts.load('14px Orbitron');
                await document.fonts.load('14px "Space Mono"');
                await document.fonts.load('14px "JetBrains Mono"');
            }'''
        )
        loaded_fonts = page.evaluate(
            '''()=>[...document.fonts].filter(f=>f.status==='loaded').map(f=>f.family.replaceAll('"',''))'''
        )
        for family in ['Share Tech Mono', 'Orbitron', 'Space Mono', 'JetBrains Mono']:
            assert family in loaded_fonts, f'missing webfont {family}: {loaded_fonts}'

        # Shared-style inheritance probe on /css/acidburn.css
        inherited = page.evaluate(
            '''async()=>{
                const sheet=[...document.styleSheets].find(s=>s.href&&new URL(s.href).pathname==='/css/acidburn.css');
                if(!sheet) return false;
                const idx=sheet.cssRules.length;
                sheet.insertRule('.section-header h2 { color: rgb(12, 34, 56); }', idx);
                let ok=false;
                for(let i=0;i<20&&!ok;i++){
                    await new Promise(r=>setTimeout(r,50));
                    ok=getComputedStyle(document.querySelector('#forum-cat-0')).color==='rgb(12, 34, 56)';
                }
                sheet.deleteRule(idx);
                return ok;
            }'''
        )
        assert inherited, 'forums page did not inherit .section-header h2 from css/acidburn.css'

        # Check all 5 viewports on Board Index
        for w, h in SIZES:
            page.set_viewport_size({'width': w, 'height': h})
            settle(page, 200)
            metrics = page.evaluate(
                '''()=>{
                    const sw=document.documentElement.scrollWidth;
                    const iw=window.innerWidth;
                    const toggle=document.querySelector('#nav-menu .nav-toggle').getBoundingClientRect();
                    const brand=document.querySelector('.header-brand').getBoundingClientRect();
                    const main=document.querySelector('#main').getBoundingClientRect();
                    return {sw,iw,toggle,brand,main};
                }'''
            )
            assert metrics['sw'] <= metrics['iw'] + 1, f'board index overflow at {w}x{h}: {metrics}'
            assert metrics['toggle']['width'] >= 44 and metrics['toggle']['height'] >= 44, f'toggle too small at {w}x{h}'
            assert metrics['brand']['left'] >= metrics['toggle']['right'] - 1, f'header brand overlap at {w}x{h}'
            assert metrics['main']['left'] >= 0 and metrics['main']['right'] <= w + 1, f'main out of bounds at {w}x{h}'

        page.set_viewport_size({'width': 1366, 'height': 768})
        settle(page, 250)
        page.screenshot(path=str(SHOTS / 'forums-index-dark-1366.png'))

        # Verify top-bar Alerts badge, NEW board badge, NSFW pill, subforum chips, and default NSFW filtering (hide mode)
        assert page.locator('#forum-notifs-count').is_visible()
        assert page.locator('#forum-notifs-count').inner_text().strip() == '2'
        assert page.locator('.forum-board-row .forum-tag--new').count() >= 1
        assert 'NSFW: Hidden' in (page.locator('#forum-nsfw-pill').text_content() or '')
        assert page.locator('.forum-board-row', has_text='SFW Slop').is_visible()
        assert page.locator('.forum-board-row', has_text='NSFW Slop').count() == 0, 'NSFW board must be hidden by default'
        owner_state['expect_nsfw_403'] = True
        page.goto('https://site.test/forums/board/nsfw-slop')
        page.wait_for_selector('.forum-nsfw-gate')
        owner_state['expect_nsfw_403'] = False
        assert '18+ CONTENT HIDDEN' in page.locator('#nsfw-gate-h').inner_text()
        page.locator('.forum-nsfw-gate button', has_text='Back to Board Index').click()
        page.wait_for_selector('.forum-board-row')

        # Alerts inbox, Watch toggle & Mark All Read (checked before opening topics clears unread state)
        page.locator('.forum-tab-btn[data-nav="notifications"]').click()
        page.wait_for_selector('#alerts-h')
        assert page.locator('.forum-notif-item--unread').count() == 2
        assert page.locator('#watched-h').is_visible()
        page.screenshot(path=str(SHOTS / 'forums-alerts-1366.png'))
        page.set_viewport_size({'width': 390, 'height': 844})
        settle(page, 200)
        assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), 'alerts overflow at 390x844'
        page.set_viewport_size({'width': 1366, 'height': 768})

        # Clicking QUOTE alert opens topic and drops unread count to 1; Watch button toggles cleanly
        page.locator('.forum-notif-item .forum-topic-link').first.click()
        page.wait_for_selector('#forum-watch-btn')
        assert page.locator('#forum-notifs-count').inner_text().strip() == '1'
        assert 'WATCHING' in page.locator('#forum-watch-btn').inner_text().upper()
        page.locator('#forum-watch-btn').click()
        page.wait_for_function("document.querySelector('#forum-watch-btn').textContent.trim() === 'Watch'")
        page.locator('#forum-watch-btn').click()
        page.wait_for_function("document.querySelector('#forum-watch-btn').textContent.includes('Watching')")

        page.locator('.forum-tab-btn[data-nav="notifications"]').click()
        page.wait_for_selector('#alerts-h')
        page.locator('#forum-view button', has_text='Mark All Read').click()
        page.wait_for_function("document.querySelector('#forum-notifs-count').hidden === true")
        page.locator('.forum-tab-btn[data-nav="index"]').click()
        page.wait_for_selector('.forum-board-row')

        wr_row = page.locator('.forum-board-row', has_text='Writers & Readers Corner')
        assert wr_row.locator('.forum-subforum-chip', has_text='Writers').is_visible()
        assert wr_row.locator('.forum-subforum-chip', has_text='Readers').is_visible()
        assert wr_row.locator('.forum-last-link', has_text='Chapter One Draft Notes').is_visible()
        wr_row.locator('.forum-board-title').click()
        page.wait_for_selector('.forum-subforums-section')
        assert 'WRITERS & READERS CORNER' in page.locator('#board-title-h').inner_text()
        assert page.locator('.forum-subforums-section .forum-board-row').count() == 2
        page.screenshot(path=str(SHOTS / 'forums-subforums-1366.png'))

        page.set_viewport_size({'width': 390, 'height': 844})
        settle(page, 200)
        assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), 'subforums overflow at 390x844'
        page.set_viewport_size({'width': 1366, 'height': 768})
        settle(page, 150)

        page.locator('.forum-subforums-section .forum-board-title', has_text='Writers').click()
        page.wait_for_selector('#board-title-h')
        assert 'WRITERS' in page.locator('#board-title-h').inner_text()
        crumbs_text = page.locator('#forum-breadcrumbs').inner_text()
        assert 'Board Index' in crumbs_text and 'Writers & Readers Corner' in crumbs_text and 'Writers' in crumbs_text
        page.locator('#forum-breadcrumbs a', has_text='Writers & Readers Corner').click()
        page.wait_for_selector('.forum-subforums-section')
        page.locator('#forum-breadcrumbs a', has_text='Board Index').click()
        page.wait_for_selector('.forum-board-row')

        # Verify clicking "Last Post" topic link directly on Board Index opens the valid /topic/did:... URL
        page.locator('.forum-board-row', has_text='Void Terminal').locator('.forum-last-link').click()
        page.wait_for_selector('#topic-head-title')
        assert '/topic/did' in page.url, f'expected /topic/did:... in URL, got {page.url}'
        page.locator('#forum-breadcrumbs a', has_text='Board Index').click()
        page.wait_for_selector('.forum-board-row')

        # Verify empty board direct "+ New Topic" CTA opens composer & creates a topic
        intro_row = page.locator('.forum-board-row', has_text='Introductions')
        intro_row.locator('button', has_text='+ New Topic').click()
        page.wait_for_selector('#board-title-h')
        assert page.locator('.forum-composer-vessel:not([hidden])').is_visible(), 'compose=1 should open composer'
        page.locator('.forum-composer-vessel input[name="title"]').fill('First Hello from Introductions')
        page.locator('.forum-composer-vessel textarea[name="body"]').fill('[b]Testing posting on new board.[/b]')
        page.locator('.forum-composer-vessel button', has_text='Post Topic').click()
        page.wait_for_selector('#topic-head-title')
        assert 'First Hello from Introductions' in page.locator('#topic-head-title').inner_text()

        # Navigate back to Board Index via breadcrumb, click board row description, then click topic row subtext (full-row clickable)
        page.locator('#forum-breadcrumbs a', has_text='Board Index').click()
        page.wait_for_selector('.forum-board-row')
        page.locator('.forum-board-row', has_text='Void Terminal').locator('.forum-board-desc').click()
        page.wait_for_selector('.forum-topic-row')
        page.locator('.forum-topic-row .forum-topic-sub').first.click()
        page.wait_for_selector('.forum-postbit')
        assert page.locator('.forum-quote').count() >= 2
        assert page.locator('.forum-code').count() >= 1
        assert page.locator('.forum-spoiler').count() >= 1
        assert page.locator('.forum-inline-spoiler').count() >= 1
        assert page.locator('.forum-nsfw-block--hidden').count() >= 1
        assert 'Adult detail' not in page.locator('.forum-postbit').first.inner_text()
        inline_sp = page.locator('.forum-inline-spoiler').first
        inline_sp.click()
        assert 'is-revealed' in (inline_sp.get_attribute('class') or '')
        assert page.locator('.forum-signature').count() >= 2
        assert page.locator('.forum-postbit .forum-pronouns-flair').count() >= 2
        assert page.locator('.forum-postbit .forum-bot-badge').count() >= 1
        assert 'Signal relay bot' in page.locator('.forum-postbit .forum-bot-meta').first.inner_text()
        assert 'she/they' in page.locator('.forum-postbit .forum-pronouns-flair').nth(0).inner_text()
        assert 'he/they' in page.locator('.forum-postbit .forum-pronouns-flair').nth(1).inner_text()
        page.screenshot(path=str(SHOTS / 'forums-thread-dark-1366.png'))

        # Check Light Cobalt polarity on thread postbits + mobile 390x844
        page.evaluate("AcidburnMode.setMode('light')")
        settle(page, 250)
        page.screenshot(path=str(SHOTS / 'forums-thread-light-1366.png'))
        page.set_viewport_size({'width': 390, 'height': 844})
        settle(page, 200)
        assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), 'thread overflow at 390x844'
        page.screenshot(path=str(SHOTS / 'forums-thread-light-390.png'))
        page.set_viewport_size({'width': 1366, 'height': 768})
        page.evaluate("AcidburnMode.setMode('dark')")
        settle(page, 200)

        # Quote & Quick Reply + Private R2 Media Upload + Asset Limit Warnings
        page.locator('.forum-postbit-actions button', has_text='Quote').first.click()
        composer = page.locator('.forum-composer-vessel')
        composer.locator('.forum-bb-btn--media').click()
        composer.locator('.forum-media-drawer:not([hidden])').wait_for(state='visible')
        assert '9.00 GB' in composer.locator('.forum-media-warning').inner_text()
        assert composer.locator('.forum-media-meter').is_visible()
        mp4_sample = bytes([
            0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70,
            0x69, 0x73, 0x6F, 0x6D, 0x00, 0x00, 0x02, 0x00,
        ])
        composer.locator('.forum-media-alt-input').fill('Walkthrough of Acid Burn settings')
        composer.locator('.forum-media-file-input').set_input_files({'name': 'tour.mp4', 'mimeType': 'video/mp4', 'buffer': mp4_sample})
        page.wait_for_function("document.querySelector('.forum-composer-vessel textarea').value.includes('[video=tour.mp4 alt=\"Walkthrough of Acid Burn settings\"]')")
        composer.locator('.forum-media-file-input').set_input_files({'name': 'shot.png', 'mimeType': 'image/png', 'buffer': TINY_PNG})
        page.wait_for_function("document.querySelector('.forum-composer-vessel textarea').value.includes('[img=shot.png]')")
        shot_row = composer.locator('.forum-media-draft-list .forum-media-item', has_text='shot.png')
        assert composer.locator('.forum-media-draft-list .forum-media-item').count() == 2
        shot_row.locator('button', has_text='Add Alt').click()
        shot_row.locator('.forum-media-alt-edit-input').fill('Neon grid test image')
        shot_row.locator('button', has_text='Save Alt').click()
        page.wait_for_function("document.querySelector('.forum-composer-vessel textarea').value.includes('[img=shot.png alt=\"Neon grid test image\"]')")
        assert composer.locator('.forum-media-draft-list .forum-media-item').count() == 2
        assert composer.locator('details.forum-media-library').count() == 0
        page.screenshot(path=str(SHOTS / 'forums-media-composer-1366.png'))
        ta_val = composer.locator('textarea').input_value()
        assert '[quote=alice.example]' in ta_val
        composer.locator('textarea').fill(ta_val + '\nBrowser verification reply.')
        composer.locator('button', has_text='Post Reply').click()
        page.wait_for_function('document.querySelectorAll(".forum-postbit").length === 3')
        assert page.locator('.forum-postbit .forum-media-video').count() == 1
        assert page.locator('.forum-postbit .forum-media-img').count() == 1
        assert page.locator('.forum-postbit .forum-media-img').evaluate('el => el.complete && el.naturalWidth > 0'), 'uploaded forum image failed to paint'
        assert page.locator('.forum-postbit .forum-media-video').get_attribute('aria-label') == 'Walkthrough of Acid Burn settings'
        assert page.locator('.forum-postbit .forum-media-img').get_attribute('alt') == 'Neon grid test image'
        vid_alt_det = page.locator('.forum-postbit .forum-media-card--video details.forum-media-alt')
        vid_alt_det.locator('summary').click()
        assert vid_alt_det.get_attribute('open') is not None
        assert 'Walkthrough of Acid Burn settings' in vid_alt_det.inner_text()
        img_alt_det = page.locator('.forum-postbit .forum-media-card--image details.forum-media-alt')
        img_alt_det.locator('summary').click()
        assert img_alt_det.get_attribute('open') is not None
        assert 'Neon grid test image' in img_alt_det.inner_text()
        page.set_viewport_size({'width': 390, 'height': 844})
        settle(page, 180)
        assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), 'media post overflow at 390x844'
        page.set_viewport_size({'width': 1366, 'height': 768})
        # Verify frozen 9.00 GB banner, disabled input, and empty draft list + collapsed Previous uploads library
        owner_state['media_base_used'] = 9_000_000_000
        composer.locator('.forum-bb-btn--media').click()
        composer.locator('.forum-media-warning--frozen').wait_for(state='visible')
        assert composer.locator('.forum-media-file-input').is_disabled()
        assert composer.locator('.forum-media-draft-list .forum-media-item').count() == 0, 'fresh post must not show prior uploads as attached'
        lib_det = composer.locator('details.forum-media-library')
        assert lib_det.is_visible()
        assert lib_det.get_attribute('open') is None
        assert 'Previous uploads (2)' in lib_det.locator('summary').inner_text()
        lib_det.locator('summary').click()
        assert lib_det.locator('.forum-media-library-list .forum-media-item').count() == 2
        assert lib_det.locator('button', has_text='Delete from R2').count() == 2
        owner_state['media_base_used'] = 0

        # Members, Settings & Live Appearance Preview, Mod/Admin (Owner sees Admins tab!)
        page.locator('.forum-tab-btn[data-nav="members"]').click()
        page.wait_for_selector('.forum-data-table')
        assert page.locator('.forum-data-table .forum-pronouns-flair').count() >= 2
        assert page.locator('.forum-data-table .forum-bot-badge').count() >= 1
        assert 'Bot: Signal relay bot' in page.locator('.forum-data-table').inner_text()
        page.locator('#forum-nsfw-pill').click()
        page.wait_for_selector('#content-filter-h')
        page.wait_for_selector('#forum-settings-preview .forum-postbit')
        assert page.locator('input[name="notifyReplies"]').is_checked()
        assert page.locator('input[name="notifyQuotes"]').is_checked()
        assert page.locator('input[name="notifyMentions"]').is_checked()
        assert page.locator('input[name="autoWatchTopics"]').is_checked()
        page.locator('input[name="notifyMentions"]').uncheck()
        filter_box = page.locator('#content-filter-h').bounding_box()
        assert filter_box and filter_box['y'] < 450, f'NSFW filter card not above the fold: {filter_box}'
        page.locator('input[name="pronouns"]').fill('fae/faer')
        assert page.locator('#forum-settings-preview .forum-pronouns-flair').inner_text() == 'fae/faer'
        assert page.locator('input[name="botLabel"]').is_hidden()
        page.locator('input[name="isBot"]').check()
        assert page.locator('input[name="botLabel"]').is_visible()
        page.locator('input[name="botLabel"]').fill('Relay helper @lastnpcalex.agency')
        assert page.locator('#forum-settings-preview .forum-bot-badge').is_visible()
        assert 'Bot: Relay helper @lastnpcalex.agency' in page.locator('#forum-settings-preview .forum-bot-meta').inner_text()
        page.locator('.forum-nsfw-seg button[data-nsfw-mode="warn"]').click()
        page.locator('button', has_text='Save NSFW Filter').click()
        page.wait_for_function("document.querySelector('#forum-nsfw-pill').textContent.includes('Warn')")
        page.screenshot(path=str(SHOTS / 'forums-settings-1366.png'))

        # Switch to Classic phpBB skin + Clean Sans + Solid background -> verify preview & live page update cleanly
        page.locator('.forum-skin-card[data-skin="classic-phpbb"]').click()
        page.locator('select[aria-label="Forum Font"]').select_option('sans')
        page.locator('select[aria-label="Forum Background Style"]').select_option('solid')
        settle(page, 250)
        assert page.evaluate('document.body.getAttribute("data-forum-theme") === "classic-phpbb"')
        assert page.evaluate('document.getElementById("forum-settings-preview").getAttribute("data-forum-theme") === "classic-phpbb"')
        assert page.evaluate('document.body.getAttribute("data-forum-canvas") === "off"')
        assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1')
        page.screenshot(path=str(SHOTS / 'forums-phpbb-1366.png'))

        # Switch to Midnight Slate, import Bluesky PFP, Save Settings, reload to confirm persistence + 390px mobile layout
        page.locator('.forum-skin-card[data-skin="clean-dark"]').click()
        page.locator('select[aria-label="Panel Frame Style"]').select_option('rounded')
        page.locator('button', has_text='Import Bluesky PFP').click()
        page.wait_for_selector('.forum-avatar--preview[src^="data:image/"]')
        page.locator('.forum-save-bar button', has_text='Save Settings').click()
        page.wait_for_function("document.querySelector('#forum-status').textContent.includes('saved')")
        page.reload()
        page.wait_for_selector('#forum-settings-preview .forum-postbit')
        assert page.evaluate('document.body.getAttribute("data-forum-theme") === "clean-dark"')
        assert page.evaluate('document.body.getAttribute("data-forum-frame") === "rounded"')
        assert page.locator('#forum-viewer-pronouns').is_visible()
        assert page.locator('#forum-viewer-pronouns').inner_text() == 'fae/faer'
        assert page.locator('#forum-viewer-bot').is_visible()
        assert page.locator('#forum-viewer-bot').inner_text().strip() == 'BOT'
        assert not page.locator('input[name="notifyMentions"]').is_checked()
        page.screenshot(path=str(SHOTS / 'forums-clean-dark-1366.png'))

        page.set_viewport_size({'width': 390, 'height': 844})
        settle(page, 250)
        assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), 'settings overflow at 390x844'
        page.screenshot(path=str(SHOTS / 'forums-settings-390.png'))
        page.set_viewport_size({'width': 1366, 'height': 768})

        # Uncheck voluntary bot label and verify it clears from preview & top viewer bar
        page.locator('input[name="isBot"]').uncheck()
        assert page.locator('input[name="botLabel"]').is_hidden()
        assert page.locator('#forum-settings-preview .forum-bot-badge').count() == 0

        # Reset back to Acid Burn defaults and save (keeping nsfwMode='warn' from settings save, verify warn gate on NSFW Slop, then restore hide)
        page.locator('.forum-save-bar button', has_text='Reset to Acid Burn').click()
        page.locator('.forum-save-bar button', has_text='Save Settings').click()
        page.wait_for_function('document.body.getAttribute("data-forum-theme") === "acidburn"')
        page.locator('.forum-tab-btn[data-nav="index"]').click()
        nsfw_row = page.locator('.forum-board-row', has_text='NSFW Slop')
        nsfw_row.wait_for(state='visible')
        assert nsfw_row.locator('.forum-tag--nsfw').is_visible()
        assert '18+ / NSFW topic' in nsfw_row.inner_text()
        nsfw_row.locator('.forum-board-title').click()
        page.wait_for_selector('.forum-nsfw-gate')
        assert '18+ / NSFW CONTENT WARNING' in page.locator('#nsfw-gate-h').inner_text()
        page.screenshot(path=str(SHOTS / 'forums-nsfw-warn-1366.png'))
        page.locator('.forum-nsfw-gate button', has_text='Continue (18+)').click()
        page.wait_for_selector('#board-title-h')
        assert 'NSFW SLOP' in page.locator('#board-title-h').inner_text()

        # Verify inline [nsfw] body block under warn mode renders collapsed <details> and expands on click
        page.locator('#forum-breadcrumbs a', has_text='Board Index').click()
        page.locator('.forum-board-row', has_text='Void Terminal').locator('.forum-last-link').click()
        page.wait_for_selector('details.forum-nsfw-block')
        nsfw_det = page.locator('details.forum-nsfw-block').first
        assert nsfw_det.get_attribute('open') is None
        nsfw_det.locator('summary').click()
        assert nsfw_det.get_attribute('open') is not None
        assert 'Adult detail' in nsfw_det.inner_text()

        page.locator('#forum-nsfw-pill').click()
        page.wait_for_selector('.forum-nsfw-seg button[data-nsfw-mode="hide"]')
        page.locator('.forum-nsfw-seg button[data-nsfw-mode="hide"]').click()
        page.locator('button', has_text='Save NSFW Filter').click()
        page.wait_for_function("document.querySelector('#forum-nsfw-pill').textContent.includes('Hidden')")

        page.locator('.forum-tab-btn[data-nav="mod"]').click()
        page.wait_for_selector('.forum-admin-tabs')
        page.wait_for_selector('.forum-data-table button:has-text("Open")')
        assert page.locator('select[aria-label="Parent Board"] option', has_text='Writers & Readers Corner').count() == 1
        assert page.locator('.forum-admin-parent-tag', has_text='writers-readers').count() == 2
        assert page.locator('.forum-data-table button', has_text='Mark SFW').count() >= 1
        assert page.locator('.forum-admin-tabs button', has_text='Admins (Owner Only)').is_visible()
        page.locator('.forum-admin-tabs button', has_text='Storage').click()
        page.wait_for_selector('.forum-admin-body .forum-data-table')
        storage_text = page.locator('.forum-admin-body .forum-data-table').inner_text()
        assert 'tour.mp4' in storage_text
        assert 'Walkthrough of Acid Burn settings' in storage_text
        page.locator('.forum-admin-tabs button', has_text='Admins (Owner Only)').click()
        page.wait_for_selector('button:has-text("Grant Admin Role")')
        page.screenshot(path=str(SHOTS / 'forums-owner-admins-1366.png'))

        # Switch to BH mode, Hide UI / Escape, reload persistence, and keyboard nav
        page.evaluate("AcidburnMode.setMode('bh')")
        page.wait_for_function('document.body.classList.contains("space-mode")')
        settle(page, 300)
        assert page.locator('#space-bh-canvas').count() == 1
        page.locator('#btn-hide-ui').click()
        settle(page, 150)
        assert page.evaluate('document.body.classList.contains("ui-hidden")')
        page.keyboard.press('Escape')
        settle(page, 150)
        assert not page.evaluate('document.body.classList.contains("ui-hidden")')

        page.reload()
        page.wait_for_function('document.body.classList.contains("space-mode")')
        assert page.locator('#space-bh-canvas').count() == 1

        toggle = page.locator('#nav-menu .nav-toggle')
        toggle.focus()
        page.keyboard.press('Enter')
        page.locator('#nav-menu a[href="/forums.html"]').wait_for(state='visible')
        page.keyboard.press('Escape')
        assert page.evaluate('document.activeElement.classList.contains("nav-toggle")')

        # Typing & mobile Safari optimization checks in BH mode:
        # Desktop stays unpaused while typing; mobile/touch pauses GPU rendering & disables backdrop-filter.
        page.locator('.forum-tab-btn[data-nav="index"]').click()
        page.wait_for_selector('.forum-board-row')
        page.locator('.forum-board-row', has_text='Void Terminal').locator('.forum-board-title').click()
        page.wait_for_selector('#board-title-h')
        page.locator('button', has_text='+ New Topic').click()
        page.wait_for_selector('.forum-composer-vessel:not([hidden]) textarea[name="body"]')
        page.evaluate('document.activeElement && document.activeElement.blur()')
        page.wait_for_function('!document.body.classList.contains("typing-active")')
        webgl2_ok = page.evaluate('Boolean(window.__SIGNAL_SPACE_STATE__ && window.__SIGNAL_SPACE_STATE__.webgl2)')
        if webgl2_ok:
            assert not page.evaluate('window.__SIGNAL_SPACE_STATE__.paused'), 'BH renderer should be unpaused initially'
            page.evaluate('AcidburnMode.setCanvasSuspended(true)')
            assert page.evaluate('window.__SIGNAL_SPACE_STATE__.paused') is True, 'setCanvasSuspended(true) should pause BH'
            page.evaluate('AcidburnMode.setCanvasSuspended(false)')
            assert page.evaluate('window.__SIGNAL_SPACE_STATE__.paused') is False, 'setCanvasSuspended(false) should resume BH'

        composer_ta = page.locator('.forum-composer-vessel textarea[name="body"]')
        composer_ta.focus()
        page.keyboard.type('Desktop typing check')
        settle(page, 180)
        assert not page.evaluate('document.body.classList.contains("typing-active")'), 'desktop should not pause typing'
        if webgl2_ok:
            assert not page.evaluate('window.__SIGNAL_SPACE_STATE__.paused'), 'desktop BH must stay running while typing'
        composer_ta.fill('')
        page.evaluate('document.activeElement && document.activeElement.blur()')

        page.set_viewport_size({'width': 390, 'height': 844})
        settle(page, 250)
        composer_ta.focus()
        page.wait_for_function('document.body.classList.contains("typing-active")')
        if webgl2_ok:
            assert page.evaluate('window.__SIGNAL_SPACE_STATE__.paused') is True, 'mobile focus must pause BH'
        frames_before = page.evaluate('window.__SIGNAL_SPACE_STATE__ ? window.__SIGNAL_SPACE_STATE__.frames : 0')
        page.keyboard.type('iOS Safari typing check')
        settle(page, 250)
        assert 'iOS Safari typing check' in composer_ta.input_value()
        if webgl2_ok:
            frames_after = page.evaluate('window.__SIGNAL_SPACE_STATE__.frames')
            assert frames_after == frames_before, f'WebGL rendered {frames_after - frames_before} frames while typing on mobile'

        mobile_typing = page.evaluate(
            '''()=>{
                const ta = document.querySelector('.forum-composer-vessel textarea[name="body"]');
                const inp = document.querySelector('.forum-composer-vessel input[name="title"]');
                const composer = document.querySelector('.forum-composer-vessel');
                const subnav = document.querySelector('.forum-subnav-vessel');
                const header = document.querySelector('.header-bar');
                return {
                    taSize: parseFloat(getComputedStyle(ta).fontSize),
                    inpSize: parseFloat(getComputedStyle(inp).fontSize),
                    composerBlur: getComputedStyle(composer).backdropFilter,
                    subnavBlur: getComputedStyle(subnav).backdropFilter,
                    headerBlur: getComputedStyle(header).backdropFilter,
                    overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
                };
            }'''
        )
        assert mobile_typing['taSize'] >= 16, f'textarea fontSize < 16px triggers iOS zoom: {mobile_typing}'
        assert mobile_typing['inpSize'] >= 16, f'input fontSize < 16px triggers iOS zoom: {mobile_typing}'
        assert mobile_typing['composerBlur'] == 'none', f'composer kept backdrop-filter on 390px: {mobile_typing}'
        assert mobile_typing['subnavBlur'] == 'none', f'subnav kept backdrop-filter on 390px: {mobile_typing}'
        assert mobile_typing['headerBlur'] == 'none', f'header kept backdrop-filter on 390px: {mobile_typing}'
        assert not mobile_typing['overflow'], f'mobile composer overflow: {mobile_typing}'

        page.evaluate('document.activeElement.blur()')
        page.wait_for_function('!document.body.classList.contains("typing-active")')
        if webgl2_ok:
            assert not page.evaluate('window.__SIGNAL_SPACE_STATE__.paused'), 'blurring textarea must resume BH'
        page.set_viewport_size({'width': 1366, 'height': 768})
        settle(page, 200)

        assert not errors, f'errors in owner browser pass: {errors}'
        ctx.close()

        # 3. Delegated Admin check: Admins (Owner Only) tab MUST NOT render
        admin_state = make_forum_state('admin')
        ctx_adm = browser.new_context(viewport={'width': 1366, 'height': 768}, ignore_https_errors=True)
        ctx_adm.route('**/*', make_router(admin_state))
        page_adm = ctx_adm.new_page()
        errors_adm = []
        attach_error_listeners(page_adm, errors_adm)
        page_adm.goto('https://site.test/forums/mod')
        page_adm.wait_for_selector('.forum-admin-tabs')
        assert page_adm.locator('.forum-admin-tabs button', has_text='Boards').is_visible()
        assert page_adm.locator('.forum-admin-tabs button', has_text='Admins (Owner Only)').count() == 0
        assert not errors_adm, f'errors in delegated admin pass: {errors_adm}'
        ctx_adm.close()

        # 4. WebGL fallback + reduced motion pass
        ctx_nowgl = browser.new_context(
            viewport={'width': 390, 'height': 844},
            reduced_motion='reduce',
            ignore_https_errors=True,
        )
        ctx_nowgl.route('**/*', make_router(make_forum_state('member')))
        page_nowgl = ctx_nowgl.new_page()
        errors_nowgl = []
        attach_error_listeners(page_nowgl, errors_nowgl)
        page_nowgl.add_init_script(
            '''localStorage.setItem('acidburn-mode','bh');
               const get=HTMLCanvasElement.prototype.getContext;
               HTMLCanvasElement.prototype.getContext=function(t,...a){return /webgl/i.test(t)?null:get.call(this,t,...a)};'''
        )
        page_nowgl.goto('https://site.test/forums')
        page_nowgl.wait_for_selector('#forum-shell:not([hidden]) .forum-board-row')
        assert page_nowgl.evaluate('document.body.getAttribute("data-low-motion") === "true"')
        assert page_nowgl.locator('#braille-well-canvas').count() == 1
        assert page_nowgl.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1')
        assert not errors_nowgl, f'errors in WebGL fallback pass: {errors_nowgl}'
        ctx_nowgl.close()

        # 4b. Stale open SPA tab auto-recovery, draft preservation & broken-image fallback
        stale_state = make_forum_state('member')
        stale_state['expect_media_404'] = True
        stale_state['next_topic_ui_version'] = '20991231z'
        stale_state['topic']['body'] = "post 'em if you got em\n[img=1796139368434.jpg]/api/forum/media/e7a2a1f038417512278b[/img]\n[img=broken.jpg]/api/forum/media/deadbeef1234[/img]"
        stale_state['media'].append({
            'id': 'e7a2a1f038417512278b',
            'kind': 'image',
            'mime': 'image/png',
            'filename': '1796139368434.jpg',
            'sizeBytes': len(TINY_PNG),
            'altText': '',
            'url': '/api/forum/media/e7a2a1f038417512278b',
            'bbcode': '[img=1796139368434.jpg]/api/forum/media/e7a2a1f038417512278b[/img]',
            'createdAt': '2026-12-02T23:53:00.000Z',
            '_bytes': TINY_PNG,
        })
        ctx_stale = browser.new_context(viewport={'width': 1366, 'height': 768}, ignore_https_errors=True)
        ctx_stale.route('**/*', make_router(stale_state))
        page_stale = ctx_stale.new_page()
        errors_stale = []
        attach_error_listeners(page_stale, errors_stale, stale_state)
        page_stale.goto('https://site.test/forums')
        page_stale.wait_for_selector('#forum-shell:not([hidden]) .forum-board-row')
        # Simulate open SPA tab navigating into topic after a server deploy changed X-Forum-Ui-Version
        page_stale.locator('.forum-board-row', has_text='Void Terminal').locator('.forum-board-desc').click()
        page_stale.wait_for_selector('.forum-topic-row')
        page_stale.locator('.forum-topic-row').first.click()
        # SPA pushes destination URL and reloads cleanly onto updated bundle; valid image loads and broken image renders retry UI
        page_stale.wait_for_selector('.forum-postbit .forum-media-img[src="/api/forum/media/e7a2a1f038417512278b"]')
        page_stale.wait_for_function("(() => { const img = document.querySelector('.forum-media-img[src=\"/api/forum/media/e7a2a1f038417512278b\"]'); return Boolean(img && img.complete && img.naturalWidth > 0); })()")
        assert 'next_topic_ui_version' not in stale_state, 'topic version mismatch header must trigger reload once'
        page_stale.locator('.forum-media-card--error .forum-media-error-note').wait_for(state='visible')
        assert 'Image could not be loaded' in page_stale.locator('.forum-media-card--error .forum-media-error-note').inner_text()
        # Now heal backend object and click Retry -> image loads without page reload
        stale_state['expect_media_404'] = False
        stale_state['media'].append({
            'id': 'deadbeef1234',
            'kind': 'image',
            'mime': 'image/png',
            'filename': 'broken.jpg',
            'sizeBytes': len(TINY_PNG),
            'altText': '',
            'url': '/api/forum/media/deadbeef1234',
            'bbcode': '[img=broken.jpg]/api/forum/media/deadbeef1234[/img]',
            'createdAt': '2026-12-02T23:53:05.000Z',
            '_bytes': TINY_PNG,
        })
        page_stale.locator('.forum-media-card--error button', has_text='Retry').click()
        page_stale.wait_for_function("document.querySelectorAll('.forum-media-card--error').length === 0")
        page_stale.wait_for_function("(() => { const imgs = [...document.querySelectorAll('.forum-media-img')]; return imgs.length === 2 && imgs.every(i => i.complete && i.naturalWidth > 0); })()")
        # Unsaved draft protects composer from losing text when focus detects a newer server UI version
        page_stale.locator('.forum-composer-vessel textarea').fill('Draft reply waiting before reload')
        stale_state['force_ui_version'] = '20991231y'
        page_stale.evaluate("window.dispatchEvent(new Event('focus'))")
        page_stale.locator('#forum-status button', has_text='Reload Now').wait_for(state='visible')
        assert page_stale.locator('.forum-composer-vessel textarea').input_value() == 'Draft reply waiting before reload'
        assert not errors_stale, f'errors in stale-SPA & media fallback pass: {errors_stale}'
        ctx_stale.close()

        # 5. Transmission Comments Space widget browser check
        cmt_state = make_forum_state('owner')
        ctx_cmt = browser.new_context(viewport={'width': 1366, 'height': 768}, ignore_https_errors=True)
        ctx_cmt.route('**/*', make_router(cmt_state))
        page_cmt = ctx_cmt.new_page()
        errors_cmt = []
        attach_error_listeners(page_cmt, errors_cmt)
        page_cmt.goto('https://site.test/index.html')
        page_cmt.wait_for_selector('body.signal-hub')
        assert page_cmt.evaluate('!document.body.hasAttribute("data-forum-theme")'), 'forum theme leaked onto main site'
        forums_node = page_cmt.locator('#links-grid a[href="https://forums.lastnpcalex.agency"]')
        forums_node.wait_for(state='visible')
        assert 'FORUMS' in forums_node.inner_text()
        assert page_cmt.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), 'homepage overflow at 1366x768'
        page_cmt.screenshot(path=str(SHOTS / 'home-nodes-1366.png'))
        page_cmt.set_viewport_size({'width': 390, 'height': 844})
        settle(page_cmt, 200)
        assert page_cmt.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), 'homepage overflow at 390x844'
        page_cmt.set_viewport_size({'width': 1366, 'height': 768})
        settle(page_cmt, 150)
        page_cmt.evaluate(
            '''async()=>{
                const host = document.createElement('div');
                host.id = 'test-comments-mount';
                document.querySelector('main').appendChild(host);
                const mod = await import('/js/transmission-comments.js');
                await mod.mount(host, { slug: 'neam', authorDid: 'did:plc:ccxl3ictrlvtrrgh5swvvg47' });
                host.querySelector('.tx-comments-summary').click();
            }'''
        )
        page_cmt.wait_for_selector('.tx-comment-box')
        assert page_cmt.locator('.tx-mod-btn', has_text='hide').is_visible()
        assert page_cmt.locator('.tx-mod-btn', has_text='revoke user').is_visible()
        page_cmt.locator('.tx-form-text').fill('Posting into ATProto Comments Space from browser!')
        page_cmt.locator('.tx-form-submit').click()
        page_cmt.wait_for_function('document.querySelectorAll(".tx-comment-box").length === 2')
        assert not errors_cmt, f'errors in comments widget pass: {errors_cmt}'
        ctx_cmt.close()

        browser.close()
    print('All Acid Burn private forum and Space comments browser checks passed.')


if __name__ == '__main__':
    run()
