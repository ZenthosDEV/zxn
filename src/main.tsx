import '@fontsource-variable/inter'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { App } from './App'
import { Intro } from './components/Intro'
import { ToastProvider } from './components/Toast'
import { AuthProvider } from './lib/auth'
import './lib/install'
import './styles/app.css'
import './styles/home.css'

createRoot(document.getElementById('root')!).render(<StrictMode><Intro /><BrowserRouter><ToastProvider><AuthProvider><App /></AuthProvider></ToastProvider></BrowserRouter></StrictMode>)
