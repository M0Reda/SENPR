import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import authService from './services/authService'
import './index.css'

const root = ReactDOM.createRoot(document.getElementById('root'))

// Restore the session (from the HttpOnly refresh cookie) before the first render,
// so protected pages don't flash the login screen on reload.
authService.init().finally(() => {
  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  )
})
