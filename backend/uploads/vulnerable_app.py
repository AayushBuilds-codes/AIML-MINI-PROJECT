# vulnerable_app.py
import sqlite3

def authenticate_user(username):
    # VULNERABILITY 1: Hardcoded secret (CWE-798)
    secret_api_key = "12345-ABCDE-SUPER-SECRET-KEY"
    
    conn = sqlite3.connect('users.db')
    cursor = conn.cursor()
    
    # VULNERABILITY 2: SQL Injection (CWE-89)
    # Using string formatting instead of safe parameterized queries
    query = f"SELECT * FROM users WHERE username = '{username}'"
    cursor.execute(query)
    
    return cursor.fetchall()

def execute_command(user_input):
    # VULNERABILITY 3: Insecure use of eval (Code Injection / CWE-94)
    result = eval(user_input)
    return result