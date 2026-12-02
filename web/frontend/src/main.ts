import { createApp } from 'vue'

import App from '@/app.vue'
import { adopt_dev_token, adopt_token_from_location } from '@/api/session'
import { create_app_router } from '@/router'
import '@/styles/tokens.css'
import app_icon from './assets/app_icon.png'

// The administrative layer launches this client with an operation token.
adopt_token_from_location()
// In development a token may instead come from .env; ignored in a build.
adopt_dev_token()

const favicon = document.createElement('link')
favicon.rel = 'icon'
favicon.href = app_icon
document.head.append(favicon)

createApp(App).use(create_app_router()).mount('#app')
